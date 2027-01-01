use std::error::Error;
use std::io::IsTerminal;
use std::net::Ipv4Addr;
use std::path::PathBuf;
use std::process::ExitCode;

use clap::Parser;
use studio_server::engine::{
    Dependencies, EngineManager, HttpHealthCheck, JobProcessStarter, Ports,
};
use studio_server::monitor::{MemorySample, NvmlReader, WindowsMemoryReader};
use studio_server::store::ResourceLog;
use studio_server::{api, config, engine, monitor, store};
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

    /// Use fake engines instead of basalt and ComfyUI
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
    if cli.fake_engines {
        return Err("--fake-engines is not available yet".into());
    }

    let config = config::load(&cli.config)?;
    store::create_data_dir(&config.data_dir)?;

    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, config.port))
        .await
        .map_err(|error| format!("cannot listen on 127.0.0.1:{}: {error}", config.port))?;
    let address = listener.local_addr()?;
    tracing::info!("listening on http://{address}");

    let (sample_sender, memory_samples) = mpsc::unbounded_channel();
    let on_memory_sample = move |sample: &MemorySample| {
        let _ = sample_sender.send(sample.clone());
    };
    let gpu_reader = NvmlReader::default();
    let readings = monitor::start_reading(WindowsMemoryReader, gpu_reader, on_memory_sample).await;
    let resource_log = ResourceLog::new(&config.data_dir);

    let dependencies = Dependencies {
        starter: Box::new(JobProcessStarter),
        health_check: HttpHealthCheck::new()?,
        resources: Box::new(readings.clone()),
        memory_samples,
    };
    let manager = EngineManager::new(config, Ports::default(), dependencies);
    monitor::start_logging(
        resource_log,
        readings,
        engine::follow_activity(manager.subscribe()),
    );

    axum::serve(listener, api::router(address.port(), manager.clone()))
        .with_graceful_shutdown(async move {
            wait_for_ctrl_c().await;
            manager.shutdown().await;
        })
        .await?;
    tracing::info!("stopped");
    Ok(())
}

async fn wait_for_ctrl_c() {
    match tokio::signal::ctrl_c().await {
        Ok(()) => tracing::info!("Ctrl+C received, shutting down"),
        Err(error) => tracing::error!("cannot listen for Ctrl+C, shutting down: {error}"),
    }
}
