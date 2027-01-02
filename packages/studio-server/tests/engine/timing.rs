use std::net::{Ipv4Addr, Ipv6Addr, TcpListener};
use std::time::Duration;

use studio_server::engine::{Engine, EngineEnd, EngineState};
use tokio::time::{self, Instant};

use crate::support::{PLENTY_MIB, World, engine_port, failure, listen, wait_for_state};

const BASALT: Engine = Engine::Basalt;
const COMFY_UI: Engine = Engine::ComfyUi;

fn seconds(seconds: u64) -> Duration {
    Duration::from_secs(seconds)
}

fn starting(engine: Engine) -> EngineState {
    EngineState::Starting { engine }
}

fn running(engine: Engine) -> EngineState {
    EngineState::Running { engine }
}

#[tokio::test(start_paused = true)]
async fn ac_06_switch_waits_until_no_process_is_left() {
    let world = World::new();
    world.run(BASALT).await;
    world.started()[0].process.lock().unwrap().exit_delay = Some(seconds(20));
    let switched_at = Instant::now();

    world.manager.start(COMFY_UI).await.unwrap();

    wait_for_state(&world.manager, &running(COMFY_UI)).await;
    let started = world.started();
    assert_eq!(started.len(), 2);
    assert!(started[1].at - switched_at >= seconds(20));
    assert!(started[0].process.lock().unwrap().is_dropped);
}

#[tokio::test(start_paused = true)]
async fn ac_07_remaining_processes_block_every_start() {
    let world = World::new();
    *world.exit_delay.lock().unwrap() = None;
    world.run(BASALT).await;
    let stopped_at = Instant::now();

    world.manager.stop().await.unwrap();
    assert_eq!(
        world.manager.state(),
        EngineState::Stopping { engine: BASALT }
    );
    let reason = failure(&world.manager).await;

    assert_eq!(stopped_at.elapsed().as_secs(), 30);
    assert!(reason.contains("仍有 2 個行程"), "{reason}");
    let refusal = world.manager.start(COMFY_UI).await.unwrap_err();
    assert!(refusal.contains(&reason), "{refusal}");
    world.manager.start(BASALT).await.unwrap_err();
    let refusal = world.manager.retry().await.unwrap_err();
    assert!(refusal.contains("2 個行程"), "{refusal}");
    world.manager.stop().await.unwrap_err();
    assert!(matches!(world.manager.state(), EngineState::Failed { .. }));
    let started = world.started();
    assert_eq!(started.len(), 1);
    assert!(!started[0].process.lock().unwrap().is_dropped);

    started[0].process.lock().unwrap().exit_delay = Some(Duration::ZERO);
    world.manager.retry().await.unwrap();
    wait_for_state(&world.manager, &running(BASALT)).await;
    assert!(started[0].process.lock().unwrap().is_dropped);
}

#[tokio::test(start_paused = true)]
async fn ac_07_switch_from_an_engine_that_does_not_end_is_refused() {
    let world = World::new();
    *world.exit_delay.lock().unwrap() = None;
    world.run(BASALT).await;

    let refusal = world.manager.start(COMFY_UI).await.unwrap_err();

    assert!(refusal.contains("2 個行程"), "{refusal}");
    assert!(matches!(
        world.manager.state(),
        EngineState::Failed { engine: BASALT, .. }
    ));
    assert_eq!(world.started().len(), 1);
}

#[tokio::test(start_paused = true)]
async fn ac_08_both_ports_are_checked_on_ipv4_and_ipv6() {
    let world = World::new();
    let process_id = std::process::id().to_string();
    for port in [world.ports.basalt, world.ports.comfyui_default] {
        let ipv4 = || TcpListener::bind((Ipv4Addr::LOCALHOST, port)).unwrap();
        let ipv6 = || TcpListener::bind((Ipv6Addr::LOCALHOST, port)).unwrap();
        for bind in [&ipv4 as &dyn Fn() -> TcpListener, &ipv6] {
            let listener = bind();
            for engine in [BASALT, COMFY_UI] {
                let refusal = world.manager.start(engine).await.unwrap_err();
                assert!(refusal.contains(&format!("port {port}")), "{refusal}");
                assert!(refusal.contains(&process_id), "{refusal}");
                assert!(refusal.contains("engine-"), "{refusal}");
                assert_eq!(world.manager.state(), EngineState::Stopped);
            }
            drop(listener);
        }
    }
    assert!(world.started().is_empty());
}

#[tokio::test(start_paused = true)]
async fn ac_11_low_resources_refuse_the_start_with_value_and_threshold() {
    let world = World::new();
    let cases = [
        ((8_191, PLENTY_MIB), PLENTY_MIB, ["RAM", "8191", "8192"]),
        (
            (PLENTY_MIB, 24_575),
            PLENTY_MIB,
            ["commit", "24575", "24576"],
        ),
        ((PLENTY_MIB, PLENTY_MIB), 12_287, ["VRAM", "12287", "12288"]),
    ];

    for (memory, vram, expected) in cases {
        {
            let mut values = world.resources.0.lock().unwrap();
            values.memory = Ok(memory);
            values.vram = vec![Some(vram)];
        }
        let refusal = world.manager.start(BASALT).await.unwrap_err();
        for text in expected {
            assert!(refusal.contains(text), "{text} is not in {refusal}");
        }
        assert_eq!(world.manager.state(), EngineState::Stopped);
    }
    assert!(world.started().is_empty());

    {
        let mut values = world.resources.0.lock().unwrap();
        values.memory = Ok((8_192, 24_576));
        values.vram = vec![Some(12_288)];
    }
    world.manager.start(BASALT).await.unwrap();
}

#[tokio::test(start_paused = true)]
async fn ac_11_values_that_cannot_be_read_refuse_the_start() {
    let world = World::new();
    {
        let mut values = world.resources.0.lock().unwrap();
        values.memory = Err("too old".to_string());
        values.vram = vec![None];
    }

    let refusal = world.manager.start(BASALT).await.unwrap_err();

    for name in ["RAM", "commit", "VRAM"] {
        let text = format!("讀不到可用 {name}");
        assert!(refusal.contains(&text), "{refusal}");
    }
    assert!(world.started().is_empty());
}

#[tokio::test(start_paused = true)]
async fn ac_12_exit_while_running_ends_the_remaining_processes() {
    let world = World::new();
    world.run(BASALT).await;
    let connection = world.connect(BASALT).await.unwrap();

    world.started()[0].process.lock().unwrap().exit_code = Some(7);

    let reason = failure(&world.manager).await;
    assert!(reason.contains("結束代碼是 7"), "{reason}");
    assert!(world.started()[0].process.lock().unwrap().is_dropped);
    assert_eq!(connection.ended().await, EngineEnd::Failed(reason));
    world.manager.retry().await.unwrap();
    wait_for_state(&world.manager, &running(BASALT)).await;
}

#[tokio::test(start_paused = true)]
async fn ac_12_five_failed_health_checks_in_a_row_fail_the_engine() {
    let world = World::new();
    let bad = || Err("回報模型沒有載入".to_string());
    world.run(BASALT).await;
    world.set_health(vec![bad(), bad(), bad(), bad(), Ok(())]);
    time::sleep(seconds(60)).await;
    assert_eq!(world.manager.state(), running(BASALT));

    world.set_health(vec![bad()]);
    let failing_since = Instant::now();
    let reason = failure(&world.manager).await;

    assert!(reason.contains("回報模型沒有載入"), "{reason}");
    let duration = failing_since.elapsed();
    assert!(duration >= seconds(8), "{duration:?}");
    assert!(duration <= seconds(12), "{duration:?}");
}

#[tokio::test(start_paused = true)]
async fn listener_that_is_not_found_is_looked_for_again() {
    let world = World::new();
    world.never_ready();
    world.manager.start(COMFY_UI).await.unwrap();
    let started = world.started().remove(0);
    started.process.lock().unwrap().listener = None;
    world.set_health(vec![Ok(())]);

    time::sleep(seconds(10)).await;
    assert_eq!(world.manager.state(), starting(COMFY_UI));

    let listener = listen(engine_port(&started.arguments));
    started.process.lock().unwrap().listener = Some(listener);
    wait_for_state(&world.manager, &running(COMFY_UI)).await;
}

#[tokio::test(start_paused = true)]
async fn memory_samples_do_not_cancel_a_slow_health_check() {
    let world = World::new();
    world.send_normal_samples();
    world.set_health_delay(seconds(5));

    world.run(BASALT).await;
    time::sleep(seconds(60)).await;
    assert_eq!(world.manager.state(), running(BASALT));

    world.never_ready();
    let failing_since = Instant::now();
    let reason = failure(&world.manager).await;

    assert!(reason.contains("連續 5 次"), "{reason}");
    let duration = failing_since.elapsed();
    assert!(duration >= seconds(20), "{duration:?}");
    assert!(duration <= seconds(30), "{duration:?}");
}

/// Starts ComfyUI while basalt needs 20 seconds to end, and returns after one second of that.
async fn begin_slow_switch(world: &World) -> tokio::task::JoinHandle<Result<(), String>> {
    world.run(BASALT).await;
    world.started()[0].process.lock().unwrap().exit_delay = Some(seconds(20));
    let manager = world.manager.clone();
    let switch = tokio::spawn(async move { manager.start(COMFY_UI).await });
    time::sleep(seconds(1)).await;
    assert_eq!(
        world.manager.state(),
        EngineState::Stopping { engine: BASALT }
    );
    switch
}

#[tokio::test(start_paused = true)]
async fn stop_during_a_switch_wins_at_once() {
    let world = World::new();
    let switch = begin_slow_switch(&world).await;
    let stopped_at = Instant::now();

    world.manager.stop().await.unwrap();
    let refusal = switch.await.unwrap().unwrap_err();

    assert!(stopped_at.elapsed() < Duration::from_millis(10));
    assert!(refusal.contains("已被停止"), "{refusal}");
    wait_for_state(&world.manager, &EngineState::Stopped).await;
    time::sleep(seconds(60)).await;
    assert_eq!(world.manager.state(), EngineState::Stopped);
    assert_eq!(world.started().len(), 1);

    world.run(COMFY_UI).await;
}

#[tokio::test(start_paused = true)]
async fn shutdown_during_a_switch_waits_only_for_the_processes() {
    let world = World::new();
    // Without the shutdown, this would take 10 more seconds.
    world.resources.0.lock().unwrap().vram = [PLENTY_MIB, 50_000]
        .repeat(1_000)
        .into_iter()
        .map(Some)
        .collect();
    let switch = begin_slow_switch(&world).await;
    let stopped_at = Instant::now();
    let manager = world.manager.clone();
    let shutdown = tokio::spawn(async move { manager.shutdown().await });

    let refusal = switch.await.unwrap().unwrap_err();
    assert!(stopped_at.elapsed() < Duration::from_millis(10));
    assert!(refusal.contains("已被停止"), "{refusal}");

    shutdown.await.unwrap();
    assert_eq!(stopped_at.elapsed().as_secs(), 19);
    assert_eq!(world.started().len(), 1);
}

#[tokio::test(start_paused = true)]
async fn ac_15_five_low_ram_samples_in_a_row_end_the_engine() {
    for is_ready in [true, false] {
        let world = World::new();
        if is_ready {
            world.run(BASALT).await;
        } else {
            world.never_ready();
            world.manager.start(BASALT).await.unwrap();
        }
        let state = world.manager.state();

        for _ in 0..4 {
            world.sample(767, PLENTY_MIB);
        }
        world.sample(768, PLENTY_MIB);
        for _ in 0..4 {
            world.sample(767, PLENTY_MIB);
        }
        time::sleep(seconds(1)).await;
        assert_eq!(world.manager.state(), state);

        world.sample(700, PLENTY_MIB);
        let reason = failure(&world.manager).await;
        assert!(reason.contains("700 MiB"), "{reason}");
        assert!(reason.contains("768 MiB"), "{reason}");
        assert!(world.started()[0].process.lock().unwrap().is_dropped);
    }
}

#[tokio::test(start_paused = true)]
async fn ac_52_one_low_commit_sample_ends_the_engine() {
    for is_ready in [true, false] {
        let world = World::new();
        if is_ready {
            world.run(COMFY_UI).await;
        } else {
            world.never_ready();
            world.manager.start(COMFY_UI).await.unwrap();
        }
        let state = world.manager.state();
        world.sample(PLENTY_MIB, 1_024);
        time::sleep(seconds(1)).await;
        assert_eq!(world.manager.state(), state);

        world.sample(PLENTY_MIB, 1_023);

        let reason = failure(&world.manager).await;
        assert!(reason.contains("1023 MiB"), "{reason}");
        assert!(reason.contains("1024 MiB"), "{reason}");
    }
}

#[tokio::test(start_paused = true)]
async fn low_sample_from_before_the_start_does_not_end_the_next_engine() {
    let world = World::new();
    world.run(BASALT).await;
    world.started()[0].process.lock().unwrap().exit_delay = Some(seconds(5));
    world.manager.stop().await.unwrap();
    time::sleep(seconds(1)).await;
    world.sample(PLENTY_MIB, 0);

    world.run(COMFY_UI).await;
    time::sleep(seconds(5)).await;

    assert_eq!(world.manager.state(), running(COMFY_UI));
}

#[tokio::test(start_paused = true)]
async fn ten_seconds_without_memory_values_end_the_engine() {
    for is_ready in [true, false] {
        let world = World::new();
        if !is_ready {
            world.never_ready();
        }
        world.manager.start(BASALT).await.unwrap();
        time::sleep(seconds(30)).await;
        let state = world.manager.state();

        world.resources.0.lock().unwrap().memory = Err("too old".to_string());
        time::sleep(seconds(8)).await;
        assert_eq!(world.manager.state(), state);

        let lost_at = Instant::now();
        let reason = failure(&world.manager).await;
        assert!(reason.contains("10 秒"), "{reason}");
        assert!(lost_at.elapsed() <= seconds(5));
    }
}

#[tokio::test(start_paused = true)]
async fn engine_that_is_not_ready_after_120_seconds_fails() {
    let world = World::new();
    world.never_ready();
    world.manager.start(BASALT).await.unwrap();

    time::sleep(seconds(119)).await;
    assert_eq!(world.manager.state(), starting(BASALT));
    let reason = failure(&world.manager).await;

    assert!(reason.contains("120 秒"), "{reason}");
    let process = world.started()[0].process.clone();
    let process = process.lock().unwrap();
    let duration = process.terminated_at.unwrap() - world.started()[0].at;
    assert_eq!(duration.as_secs(), 120);
    assert!(process.is_dropped);
}

#[tokio::test(start_paused = true)]
async fn exit_during_the_start_fails_the_engine() {
    let world = World::new();
    world.never_ready();
    world.manager.start(COMFY_UI).await.unwrap();

    world.started()[0].process.lock().unwrap().exit_code = Some(1);

    let reason = failure(&world.manager).await;
    assert!(reason.contains("結束代碼是 1"), "{reason}");
    assert!(world.started()[0].process.lock().unwrap().is_dropped);
}

#[tokio::test(start_paused = true)]
async fn stop_during_the_start_works_at_once() {
    let world = World::new();
    world.never_ready();
    world.manager.start(BASALT).await.unwrap();
    time::sleep(seconds(10)).await;
    let stopped_at = Instant::now();

    world.manager.stop().await.unwrap();

    wait_for_state(&world.manager, &EngineState::Stopped).await;
    let started = world.started();
    let terminated_at = started[0].process.lock().unwrap().terminated_at;
    assert_eq!(terminated_at, Some(stopped_at));
    assert!(!started[0].key_path().exists());
}

#[tokio::test(start_paused = true)]
async fn stop_waits_until_three_vram_values_are_close() {
    let world = World::new();
    world.run(BASALT).await;
    let jumping = [0, 5_000, 5_100, 5_201, 5_202, 5_203];
    let settles_at_the_last = 5;
    world.resources.0.lock().unwrap().vram = jumping.map(Some).to_vec();
    let stopped_at = Instant::now();

    world.manager.stop().await.unwrap();
    wait_for_state(&world.manager, &EngineState::Stopped).await;

    // 5,100 to 5,201 is too far apart, so the last three values decide.
    let poll_interval = Duration::from_millis(200);
    assert_eq!(
        stopped_at.elapsed().as_millis(),
        (poll_interval * settles_at_the_last).as_millis()
    );
}

#[tokio::test(start_paused = true)]
async fn vram_that_does_not_settle_delays_the_stop_by_10_seconds() {
    let world = World::new();
    world.run(BASALT).await;
    world.resources.0.lock().unwrap().vram =
        [0, 50_000].repeat(100).into_iter().map(Some).collect();
    let stopped_at = Instant::now();

    world.manager.stop().await.unwrap();
    wait_for_state(&world.manager, &EngineState::Stopped).await;

    assert_eq!(stopped_at.elapsed().as_secs(), 10);
}

#[tokio::test(start_paused = true)]
async fn switch_that_the_checks_refuse_ends_in_stopped() {
    let world = World::new();
    world.run(BASALT).await;
    world.resources.0.lock().unwrap().memory = Ok((1_000, PLENTY_MIB));

    let refusal = world.manager.start(COMFY_UI).await.unwrap_err();

    assert!(refusal.contains("1000 MiB"), "{refusal}");
    assert_eq!(world.manager.state(), EngineState::Stopped);
    assert_eq!(world.started().len(), 1);
}

#[tokio::test(start_paused = true)]
async fn missing_table_is_named_and_leaves_the_running_engine_alone() {
    let world = World::with_config(|config| config.comfyui = None);
    world.run(BASALT).await;

    let refusal = world.manager.start(COMFY_UI).await.unwrap_err();

    assert!(refusal.contains("[comfyui]"), "{refusal}");
    assert_eq!(world.manager.state(), running(BASALT));
}

#[tokio::test(start_paused = true)]
async fn caller_that_goes_away_does_not_cancel_a_switch() {
    let world = World::new();
    world.run(BASALT).await;
    world.started()[0].process.lock().unwrap().exit_delay = Some(seconds(5));

    let switch = world.manager.start(COMFY_UI);
    time::timeout(seconds(1), switch).await.unwrap_err();

    wait_for_state(&world.manager, &running(COMFY_UI)).await;
}

#[tokio::test(start_paused = true)]
async fn starts_at_the_same_time_create_one_process() {
    let world = World::new();
    let manager = &world.manager;

    let (first, second) = tokio::join!(manager.start(BASALT), manager.start(BASALT));

    assert_eq!((first, second), (Ok(()), Ok(())));
    assert_eq!(world.started().len(), 1);
}

#[tokio::test(start_paused = true)]
async fn connect_waits_for_the_engine_and_tells_when_it_is_stopped() {
    let world = World::new();
    world.set_health(vec![Err("沒有回應".to_string()), Ok(())]);

    let connection = world.connect(BASALT).await.unwrap();

    assert_eq!(world.manager.state(), running(BASALT));
    let port = world.ports.basalt;
    assert_eq!(connection.base_url, format!("http://127.0.0.1:{port}"));
    let key = connection.api_key.clone().unwrap();
    assert_eq!(Some(key.secret()), world.started()[0].key.as_deref());
    assert!(!format!("{connection:?}").contains(key.secret()));

    time::timeout(seconds(100), connection.ended())
        .await
        .unwrap_err();
    world.manager.stop().await.unwrap();
    assert_eq!(connection.ended().await, EngineEnd::Stopped);
}

#[tokio::test(start_paused = true)]
async fn connect_returns_why_the_engine_is_not_running() {
    let world = World::new();
    world.never_ready();
    let reason = world.connect(BASALT).await.unwrap_err();
    assert!(reason.contains("120 秒"), "{reason}");

    world.manager.stop().await.unwrap();
    assert_eq!(world.manager.state(), EngineState::Stopped);
    let stop_later = async {
        time::sleep(seconds(5)).await;
        world.manager.stop().await.unwrap();
    };
    let (result, ()) = tokio::join!(world.connect(BASALT), stop_later);
    assert!(result.unwrap_err().contains("已被停止"));
}

#[tokio::test(start_paused = true)]
async fn process_that_cannot_be_created_fails_the_engine_without_a_key_file() {
    let world = World::new();
    *world.start_error.lock().unwrap() = Some(2);

    world.manager.start(BASALT).await.unwrap();

    let reason = failure(&world.manager).await;
    assert!(reason.contains("[basalt]"), "{reason}");
    assert!(reason.contains("錯誤代碼 2"), "{reason}");
    assert!(!world.started()[0].key_path().exists());
    world.manager.stop().await.unwrap();
    assert_eq!(world.manager.state(), EngineState::Stopped);
}

#[tokio::test(start_paused = true)]
async fn key_file_is_deleted_when_ready_and_after_a_failure() {
    let world = World::new();
    world.never_ready();
    world.manager.start(BASALT).await.unwrap();
    assert!(world.started()[0].key_path().exists());
    world.set_health(vec![Ok(())]);
    wait_for_state(&world.manager, &running(BASALT)).await;
    assert!(!world.started()[0].key_path().exists());

    world.manager.stop().await.unwrap();
    world.never_ready();
    world.manager.start(BASALT).await.unwrap();
    assert!(world.started()[1].key_path().exists());
    failure(&world.manager).await;
    assert!(!world.started()[1].key_path().exists());
    assert_ne!(world.started()[0].key, world.started()[1].key);
}

#[tokio::test(start_paused = true)]
async fn shutdown_ends_the_engine_and_refuses_later_requests() {
    let world = World::new();
    world.run(BASALT).await;
    world.started()[0].process.lock().unwrap().exit_delay = Some(seconds(3));
    let started_at = Instant::now();

    assert!(world.manager.shutdown().await);

    assert!(started_at.elapsed() >= seconds(3));
    assert!(world.manager.start(BASALT).await.is_err());
    assert_eq!(world.started().len(), 1);
}

#[tokio::test(start_paused = true)]
async fn connect_from_before_a_stop_is_refused_and_keeps_the_running_engine() {
    let world = World::new();
    let stop_count = world.manager.stop_count();
    world.manager.stop().await.unwrap();

    let refusal = world.manager.connect(COMFY_UI, stop_count).await;
    assert!(refusal.unwrap_err().contains("已被停止"));
    assert!(world.started().is_empty());

    // Another tab starts an engine after the stop.
    world.run(BASALT).await;
    let refusal = world.manager.connect(COMFY_UI, stop_count).await;
    assert!(refusal.unwrap_err().contains("已被停止"));
    time::sleep(seconds(60)).await;
    assert_eq!(world.manager.state(), running(BASALT));
    assert_eq!(world.started().len(), 1);
}

#[tokio::test(start_paused = true)]
async fn shutdown_tells_when_a_process_has_not_ended() {
    let world = World::new();
    world.run(COMFY_UI).await;
    world.started()[0].process.lock().unwrap().exit_delay = Some(seconds(3_600));

    assert!(!world.manager.shutdown().await);
}
