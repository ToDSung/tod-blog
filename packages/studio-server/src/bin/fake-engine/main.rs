//! Stands in for basalt and ComfyUI in tests.

mod basalt;
mod comfyui;
mod control;
mod listener;

use std::error::Error;
use std::net::Ipv4Addr;
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use clap::Parser;
use comfyui::ComfyUi;
use control::Control;
use listener::WebSocketSplitter;
use serde_json::json;
use tokio::net::TcpListener;
use win32job::Job;
use windows_sys::Win32::Foundation::FILETIME;
use windows_sys::Win32::System::Threading::{
    CREATE_BREAKAWAY_FROM_JOB, GetCurrentProcess, GetProcessTimes,
};

/// Every layer ends by itself after this time, so a failed test leaves no process behind.
/// Only the job of `studio-server --fake-engines` is a reason to go without it.
const MAX_LIFETIME: Duration = Duration::from_secs(60);

static UNLOADED: AtomicBool = AtomicBool::new(false);

#[derive(Parser)]
struct Options {
    /// 0 picks a free port; the output contains `port=<number>`
    #[arg(long, default_value_t = 0)]
    port: u16,

    /// Number of nested processes, this one included
    #[arg(long, default_value_t = 1)]
    layers: u32,

    /// The layer that puts itself and the layers below it into a new Job Object
    #[arg(long)]
    own_job_layer: Option<u32>,

    /// Start the second layer outside of the Job Object of this process
    #[arg(long)]
    break_away: bool,

    /// Time from the start until the engine is ready
    #[arg(long, default_value_t = 0)]
    ready_after_ms: u64,

    /// Time from the start until the first layer exits
    #[arg(long)]
    exit_after_ms: Option<u64>,

    /// Exit code used with --exit-after-ms
    #[arg(long, default_value_t = 0)]
    exit_code: i32,

    /// Time from being ready until every health check gets 503
    #[arg(long)]
    refuse_after_ms: Option<u64>,

    /// Time from being ready until `/health` reports `"loaded": false`
    #[arg(long)]
    unload_after_ms: Option<u64>,

    /// Print this environment variable to stderr
    #[arg(long)]
    print_variable: Option<String>,

    /// The folder for the pictures; without it, no image job is accepted
    #[arg(long)]
    output_directory: Option<PathBuf>,

    /// Time for one sampling step
    #[arg(long, default_value_t = 20)]
    step_ms: u64,

    /// Run until something else ends the process
    #[arg(long)]
    no_time_limit: bool,

    /// The position of this process, set by the layer above
    #[arg(long, hide = true, default_value_t = 1)]
    layer: u32,
}

#[derive(Clone, Copy)]
struct Health {
    ready_at: Instant,
    refuse_at: Option<Instant>,
    unload_at: Option<Instant>,
}

impl Health {
    fn is_ready(&self) -> bool {
        has_passed(Some(self.ready_at))
    }

    fn refuses(&self) -> bool {
        has_passed(self.refuse_at)
    }

    fn is_loaded(&self) -> bool {
        let is_unloaded = has_passed(self.unload_at) || UNLOADED.load(Ordering::Relaxed);
        self.is_ready() && !is_unloaded
    }
}

fn has_passed(time: Option<Instant>) -> bool {
    time.is_some_and(|time| Instant::now() >= time)
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn Error>> {
    let started_at = Instant::now();
    let options = Options::parse();
    if !options.no_time_limit {
        exit_later(MAX_LIFETIME, 1);
    }

    println!(
        "layer={} pid={} created={}",
        options.layer,
        std::process::id(),
        creation_time()
    );

    if options.own_job_layer == Some(options.layer) {
        // No kill-on-close here, so that only the job of the server can end these layers.
        Job::create()?.assign_current_process()?;
    }

    if options.layer > 1 {
        start_next_layer(&options)?;
        return std::future::pending().await;
    }

    println!("folder={}", std::env::current_dir()?.display());
    if let Some(name) = &options.print_variable {
        eprintln!("{name}={}", std::env::var(name)?);
    }

    if let Some(delay) = options.exit_after_ms {
        exit_later(Duration::from_millis(delay), options.exit_code);
    }
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, options.port)).await?;
    println!("port={}", listener.local_addr()?.port());
    start_next_layer(&options)?;

    let ready_at = started_at + Duration::from_millis(options.ready_after_ms);
    let after_ready = |delay: u64| ready_at + Duration::from_millis(delay);
    let health = Health {
        ready_at,
        refuse_at: options.refuse_after_ms.map(after_ready),
        unload_at: options.unload_after_ms.map(after_ready),
    };
    let router = Router::new()
        .route("/health", get(basalt_health))
        .route("/system_stats", get(comfyui_system_stats))
        // A test controls these itself, so a slow computer cannot miss the moment.
        .route("/exit", get(async || std::process::exit(0)))
        .route(
            "/unload",
            get(async || UNLOADED.store(true, Ordering::Relaxed)),
        )
        .with_state(health);
    let control = Control::default();
    let comfyui = ComfyUi::start(
        control.clone(),
        options.output_directory,
        Duration::from_millis(options.step_ms),
    );
    let router = router
        .merge(basalt::routes(control.clone()))
        .merge(comfyui.clone().routes());
    let router = control.record_requests(router);
    axum::serve(WebSocketSplitter::new(listener, comfyui), router).await?;
    Ok(())
}

async fn basalt_health(State(health): State<Health>) -> Response {
    if health.refuses() {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    }
    Json(json!({ "loaded": health.is_loaded() })).into_response()
}

async fn comfyui_system_stats(State(health): State<Health>) -> Response {
    if health.refuses() || !health.is_ready() {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    }
    Json(json!({})).into_response()
}

fn start_next_layer(options: &Options) -> Result<(), Box<dyn Error>> {
    if options.layer >= options.layers {
        return Ok(());
    }
    let mut command = Command::new(std::env::current_exe()?);
    command.args(["--layer", &(options.layer + 1).to_string()]);
    command.args(["--layers", &options.layers.to_string()]);
    if let Some(layer) = options.own_job_layer {
        command.args(["--own-job-layer", &layer.to_string()]);
    }
    if options.break_away {
        command.creation_flags(CREATE_BREAKAWAY_FROM_JOB);
    }
    command.spawn()?;
    Ok(())
}

fn exit_later(delay: Duration, code: i32) {
    thread::spawn(move || {
        thread::sleep(delay);
        std::process::exit(code);
    });
}

/// Windows reuses process IDs, so a test also compares this time.
fn creation_time() -> u64 {
    let mut created = FILETIME::default();
    let [mut exited, mut kernel, mut user] = [FILETIME::default(); 3];
    // SAFETY: the handle is always valid for the current process, and so are the pointers.
    let succeeded = unsafe {
        GetProcessTimes(
            GetCurrentProcess(),
            &mut created,
            &mut exited,
            &mut kernel,
            &mut user,
        )
    };
    assert_ne!(succeeded, 0, "{}", std::io::Error::last_os_error());
    (u64::from(created.dwHighDateTime) << 32) | u64::from(created.dwLowDateTime)
}
