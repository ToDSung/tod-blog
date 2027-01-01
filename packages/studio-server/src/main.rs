mod fake_engines;

use std::error::Error;
use std::io::IsTerminal;
use std::net::Ipv4Addr;
use std::path::PathBuf;
use std::process::ExitCode;

use clap::Parser;
use studio_server::api::Events;
use studio_server::batch::queue::{BatchQueue, EngineClients};
use studio_server::engine::{
    ApiKey, Dependencies, EngineManager, HttpHealthCheck, JobProcessStarter, Ports,
};
use studio_server::monitor::{MemorySample, NvmlReader, WindowsMemoryReader};
use studio_server::store::ResourceLog;
use studio_server::{api, config, monitor, store};
use tokio::net::TcpListener;
use tokio::sync::mpsc;

/// Local image generation server.
#[derive(Parser)]
struct Cli {
    /// Path of the config file
    #[arg(long, default_value = "studio.toml")]
    config: PathBuf,

    /// Print the RAM, commit, VRAM and GPU readings, then exit
    #[arg(long)]
    print_resources: bool,

    /// Use fake engines instead of basalt and ComfyUI, only in a debug build
    #[arg(long)]
    fake_engines: bool,
}

#[tokio::main]
async fn main() -> ExitCode {
    let cli = Cli::parse();

    tracing_subscriber::fmt()
        .with_writer(std::io::stderr)
        .with_ansi(std::io::stderr().is_terminal())
        .init();

    match run(cli).await {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            tracing::error!("{error}");
            ExitCode::FAILURE
        }
    }
}

async fn run(cli: Cli) -> Result<(), Box<dyn Error>> {
    if cli.print_resources {
        println!("{}", monitor::read_once());
        return Ok(());
    }
    if cli.fake_engines && !cfg!(debug_assertions) {
        return Err("--fake-engines is only available in a debug build".into());
    }

    let mut config = config::load(&cli.config)?;
    let fake_engines = if cli.fake_engines {
        Some(fake_engines::prepare(&mut config)?)
    } else {
        None
    };
    store::create_data_dir(&config.data_dir)?;

    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, config.port))
        .await
        .map_err(|error| format!("cannot listen on 127.0.0.1:{}: {error}", config.port))?;
    let address = listener.local_addr()?;
    tracing::info!("listening on http://{address}");
    // After the bind, so that a second server that cannot start deletes nothing.
    ApiKey::delete_leftover_files(&std::env::temp_dir());

    let (sample_sender, memory_samples) = mpsc::unbounded_channel();
    let (queue_sample_sender, queue_memory_samples) = mpsc::unbounded_channel();
    let on_memory_sample = move |sample: &MemorySample| {
        let _ = sample_sender.send(sample.clone());
        let _ = queue_sample_sender.send(sample.clone());
    };
    let gpu_reader = NvmlReader::default();
    let readings = monitor::start_reading(WindowsMemoryReader, gpu_reader, on_memory_sample).await;
    let resource_log = ResourceLog::new(&config.data_dir);

    let (ports, dependencies, queue_memory_samples) = match fake_engines {
        // Without samples, low memory never pauses the queue.
        Some((ports, dependencies)) => (ports, dependencies, mpsc::unbounded_channel().1),
        None => {
            let dependencies = Dependencies {
                starter: Box::new(JobProcessStarter),
                health_check: HttpHealthCheck::new()?,
                resources: Box::new(readings.clone()),
                memory_samples,
            };
            (Ports::default(), dependencies, queue_memory_samples)
        }
    };
    let manager = EngineManager::new(config.clone(), ports, dependencies);
    let clients = EngineClients {
        data_dir: config.data_dir.clone(),
    };
    let queue = BatchQueue::start(
        config.clone(),
        manager.clone(),
        clients,
        queue_memory_samples,
    )?;
    monitor::start_logging(resource_log, readings.clone(), queue.follow_activity());

    let events = Events::start(&config, queue.clone(), readings).await;
    let router = api::router(
        address.port(),
        config.ui_dir.as_deref(),
        queue,
        events.clone(),
    );
    let stop = async move {
        wait_for_ctrl_c().await;
        events.close();
        manager.shutdown().await;
    };
    api::serve(listener, router, stop).await?;
    tracing::info!("stopped");
    Ok(())
}

async fn wait_for_ctrl_c() {
    match tokio::signal::ctrl_c().await {
        Ok(()) => tracing::info!("Ctrl+C received, shutting down"),
        Err(error) => tracing::error!("cannot listen for Ctrl+C, shutting down: {error}"),
    }
}
