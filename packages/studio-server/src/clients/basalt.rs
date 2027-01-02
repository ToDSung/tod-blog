use std::time::Duration;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use serde_json::{Value, json};

use super::{JobError, http_client, send_for_json};
use crate::engine::{ApiKey, Engine};
use crate::store::ReferenceFile;

/// A prompt can take minutes, because most of the model may be read from the SSD.
const ANSWER_TIMEOUT: Duration = Duration::from_secs(600);

/// Far more than one long prompt needs, and small enough to end an answer that repeats itself.
const MAX_TOKENS: u32 = 4_096;

const BUILT_IN_SYSTEM_PROMPT: &str = "You write prompts for an image generation model. \
    Answer with exactly one image prompt and nothing else: one paragraph of plain text, \
    without a title, analysis, explanation, list, alternatives, Markdown or quotation marks. \
    Describe the subject, the setting, the composition, the light and the style. \
    When the user sends a picture, write the prompt that would generate that picture, \
    and follow the text of the user for everything that should differ. \
    Write in the language of the user.";

#[derive(Debug, Clone, Copy)]
pub struct PromptRequest<'a> {
    /// The built-in one is used when this is blank.
    pub system_prompt: &'a str,
    /// After the expansion of dynamic prompts.
    pub user_prompt: &'a str,
    pub reference: Option<&'a ReferenceFile>,
}

pub struct BasaltClient {
    http: reqwest::Client,
    base_url: String,
    api_key: ApiKey,
}

impl BasaltClient {
    /// `base_url` and `api_key` come from the `Connection` of the running engine.
    pub fn new(base_url: &str, api_key: ApiKey) -> reqwest::Result<Self> {
        Ok(Self {
            http: http_client()?,
            base_url: base_url.to_string(),
            api_key,
        })
    }

    /// Returns one prompt. Dropping the future closes the request.
    pub async fn write_prompt(&self, request: PromptRequest<'_>) -> Result<String, JobError> {
        let system_prompt = match request.system_prompt.trim() {
            "" => BUILT_IN_SYSTEM_PROMPT,
            _ => request.system_prompt,
        };
        let user_content = match request.reference {
            None => json!(request.user_prompt),
            Some(reference) => {
                let media_type = reference.format.media_type();
                let data = STANDARD.encode(&reference.bytes);
                json!([
                    { "type": "text", "text": request.user_prompt },
                    {
                        "type": "image_url",
                        "image_url": { "url": format!("data:{media_type};base64,{data}") },
                    },
                ])
            }
        };
        let body = json!({
            "model": "qwen4",
            "messages": [
                { "role": "system", "content": system_prompt },
                { "role": "user", "content": user_content },
            ],
            "enable_thinking": false,
            "max_tokens": MAX_TOKENS,
        });
        let request = self
            .http
            .post(format!("{}/v1/chat/completions", self.base_url))
            .timeout(ANSWER_TIMEOUT)
            .bearer_auth(self.api_key.secret())
            .json(&body);
        let answer = send_for_json(Engine::Basalt, request).await?;

        let choice = &answer["choices"][0];
        if choice["finish_reason"] == "length" {
            return Err(JobError::CutOffPrompt);
        }
        match choice["message"].get("content") {
            // basalt sends null for an answer without text.
            Some(Value::Null) => Err(JobError::EmptyPrompt),
            Some(Value::String(content)) => match content.trim() {
                "" => Err(JobError::EmptyPrompt),
                prompt => Ok(prompt.to_string()),
            },
            _ => {
                tracing::error!("the answer of basalt has no text in its first choice");
                Err(JobError::UnexpectedAnswer(Engine::Basalt))
            }
        }
    }
}
