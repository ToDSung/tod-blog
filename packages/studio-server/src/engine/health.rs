use std::time::Duration;

use serde_json::Value;

use super::Engine;

/// Python can be busy for a few seconds without being broken.
const ANSWER_TIMEOUT: Duration = Duration::from_secs(5);

/// Every run of an engine gets its own clone.
pub trait HealthCheck: Clone + Send + Sync + 'static {
    /// The error completes the sentence "the engine ...", in the language of the user.
    fn check(
        &self,
        engine: Engine,
        base_url: &str,
    ) -> impl Future<Output = Result<(), String>> + Send;
}

#[derive(Clone)]
pub struct HttpHealthCheck {
    client: reqwest::Client,
}

impl HttpHealthCheck {
    pub fn new() -> reqwest::Result<Self> {
        let client = reqwest::Client::builder()
            .timeout(ANSWER_TIMEOUT)
            // Without this, the variable HTTP_PROXY would send the checks to another host.
            .no_proxy()
            .build()?;
        Ok(Self { client })
    }
}

impl HealthCheck for HttpHealthCheck {
    async fn check(&self, engine: Engine, base_url: &str) -> Result<(), String> {
        let path = match engine {
            Engine::Basalt => "/health",
            Engine::ComfyUi => "/system_stats",
        };
        let no_answer = |_| "沒有回應".to_string();
        let response = self.client.get(format!("{base_url}{path}")).send().await;
        let response = response.map_err(no_answer)?;
        let status = response.status();
        if status != reqwest::StatusCode::OK {
            return Err(format!("回應 HTTP {}", status.as_u16()));
        }
        if engine == Engine::Basalt {
            let health: Value = response.json().await.map_err(no_answer)?;
            if health["loaded"] != true {
                return Err("回報模型沒有載入".to_string());
            }
        }
        Ok(())
    }
}
