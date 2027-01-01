use std::error::Error;
use std::io::IsTerminal;
use std::net::Ipv4Addr;
use std::path::PathBuf;
use std::process::ExitCode;

use clap::Parser;
use studio_server::{api, config};
use tokio::net::TcpListener;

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
        return Err("--print-resources is not available yet".into());
    }
    if cli.fake_engines {
        return Err("--fake-engines is not available yet".into());
    }

    let config = config::load(&cli.config)?;

    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, config.port))
        .await
        .map_err(|error| format!("cannot listen on 127.0.0.1:{}: {error}", config.port))?;
    let address = listener.local_addr()?;
    tracing::info!("listening on http://{address}");

    axum::serve(listener, api::router(address.port()))
        .with_graceful_shutdown(wait_for_ctrl_c())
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
