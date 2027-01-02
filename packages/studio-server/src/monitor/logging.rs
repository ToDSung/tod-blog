use std::time::Duration;

use serde::Serialize;
use tokio::sync::watch;
use tokio::task;
use tokio::time::{self, MissedTickBehavior};

use super::{Failures, Readings, Summary};
use crate::store::{LocalTime, ResourceLog};

const LOG_INTERVAL: Duration = Duration::from_secs(5);

/// What the server does at the moment of a log record.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Activity {
    pub engine_state: String,
    pub running_batch: Option<String>,
}

#[derive(Serialize)]
struct LogRecord {
    time: String,
    #[serde(flatten)]
    summary: Summary,
    #[serde(flatten)]
    activity: Activity,
}

/// Writes one record immediately, then one every 5 seconds.
pub fn start_logging(
    mut log: ResourceLog,
    readings: Readings,
    activity: watch::Receiver<Activity>,
) {
    tokio::spawn(async move {
        let mut failures = Failures::default();
        let mut ticks = time::interval(LOG_INTERVAL);
        ticks.set_missed_tick_behavior(MissedTickBehavior::Skip);
        loop {
            ticks.tick().await;
            let time = LocalTime::now();
            let record = LogRecord {
                time: time.to_string(),
                summary: Summary::new(readings.memory(), readings.gpu(), &mut failures),
                activity: activity.borrow().clone(),
            };
            log = write_record(log, time, record).await;
        }
    });
}

/// Returns the log for the next record, also when this write fails or panics.
async fn write_record(
    log: ResourceLog,
    time: LocalTime,
    record: impl Serialize + Send + 'static,
) -> ResourceLog {
    let mut writing_log = log.clone();
    // A slow disk must not block the threads that run the other tasks.
    let write = task::spawn_blocking(move || {
        if let Err(error) = writing_log.write(time, &record) {
            tracing::error!("resource log: {error}");
        }
        writing_log
    });
    match write.await {
        Ok(written_log) => written_log,
        Err(panic) => {
            tracing::error!("resource log: {panic}");
            log
        }
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use serde::Serializer;

    use super::*;

    struct PanickingRecord;

    impl Serialize for PanickingRecord {
        fn serialize<S: Serializer>(&self, _: S) -> Result<S::Ok, S::Error> {
            panic!("this panic belongs to the test");
        }
    }

    #[tokio::test]
    async fn log_is_usable_after_a_panic() {
        let data_dir = tempfile::tempdir().unwrap();
        let log = ResourceLog::new(data_dir.path());

        let log = write_record(log, LocalTime::now(), PanickingRecord).await;
        write_record(log, LocalTime::now(), "next").await;

        let entry = fs::read_dir(data_dir.path().join("logs")).unwrap().next();
        let text = fs::read_to_string(entry.unwrap().unwrap().path()).unwrap();
        assert_eq!(text, "\"next\"\n");
    }
}
