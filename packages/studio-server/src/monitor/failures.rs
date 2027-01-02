use std::collections::HashSet;
use std::fmt::Display;

/// The names of the values that could not be read the last time.
#[derive(Default)]
pub struct Failures(HashSet<&'static str>);

impl Failures {
    /// Logs an error only when the same value could be read before.
    pub fn check<T, E: Display>(&mut self, name: &'static str, result: Result<T, E>) -> Option<T> {
        match result {
            Ok(value) => {
                self.0.remove(name);
                Some(value)
            }
            Err(error) => {
                if self.0.insert(name) {
                    tracing::warn!("cannot read {name}: {error}");
                }
                None
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::sync::Mutex;

    use super::*;

    #[test]
    fn failure_is_logged_only_when_it_starts() {
        let log = tempfile::NamedTempFile::new().unwrap();
        let subscriber = tracing_subscriber::fmt()
            .with_writer(Mutex::new(log.reopen().unwrap()))
            .finish();

        tracing::subscriber::with_default(subscriber, || {
            let mut failures = Failures::default();
            failures.check("VRAM", Err::<(), _>("first"));
            failures.check("VRAM", Err::<(), _>("second"));
            failures.check("GPU usage", Err::<(), _>("other value"));
            failures.check("VRAM", Ok::<_, &str>(()));
            failures.check("VRAM", Err::<(), _>("third"));
        });

        let text = fs::read_to_string(log.path()).unwrap();
        let logged: Vec<&str> = text
            .lines()
            .map(|line| line.rsplit(": ").next().unwrap())
            .collect();
        assert_eq!(logged, ["first", "other value", "third"]);
    }
}
