use std::time::Duration;

use serde_json::{Value, json};
use studio_server::clients::{BasaltClient, JobError, PromptRequest};
use studio_server::engine::{ApiKey, Engine};
use studio_server::store::{PictureFormat, ReferenceFile};

use crate::support::{FakeEngine, closed_address, skip_time};

const PLAIN: PromptRequest = PromptRequest {
    system_prompt: "Write about landscapes.",
    user_prompt: "a quiet valley in autumn",
    reference: None,
};

fn client(engine: &FakeEngine) -> BasaltClient {
    BasaltClient::new(&engine.base_url, ApiKey::random().unwrap()).unwrap()
}

/// Sends one request and returns its JSON as basalt received it.
async fn received_json(request: PromptRequest<'_>) -> Value {
    let engine = FakeEngine::start(&[]);
    client(&engine).write_prompt(request).await.unwrap();
    let mut received = engine.received("/v1/chat/completions").await;
    assert_eq!(received.len(), 1);
    received.remove(0)["json"].take()
}

#[tokio::test]
async fn request_turns_thinking_off_and_keeps_both_prompts() {
    let json = received_json(PLAIN).await;

    assert_eq!(json["enable_thinking"], false);
    assert_eq!(json["model"], "qwen4");
    assert!(json["max_tokens"].as_u64().unwrap() >= 1_000);
    let messages = json!([
        { "role": "system", "content": "Write about landscapes." },
        { "role": "user", "content": "a quiet valley in autumn" },
    ]);
    assert_eq!(json["messages"], messages);
}

#[tokio::test]
async fn blank_system_prompt_is_replaced_by_one_that_asks_for_a_single_prompt() {
    for system_prompt in ["", " \n\t"] {
        let json = received_json(PromptRequest {
            system_prompt,
            ..PLAIN
        })
        .await;

        assert_eq!(json["messages"][0]["role"], "system");
        let content = json["messages"][0]["content"].as_str().unwrap();
        assert!(content.contains("exactly one image prompt"), "{content}");
        assert_eq!(json["messages"][1]["content"], PLAIN.user_prompt);
    }
}

#[tokio::test]
async fn key_is_sent_as_a_bearer_token() {
    let engine = FakeEngine::start(&[]);
    let key = ApiKey::random().unwrap();
    let client = BasaltClient::new(&engine.base_url, key.clone()).unwrap();

    client.write_prompt(PLAIN).await.unwrap();

    let received = engine.received("/v1/chat/completions").await;
    let expected = format!("Bearer {}", key.secret());
    assert_eq!(received[0]["headers"]["authorization"], expected);
}

#[tokio::test]
async fn reference_image_follows_the_text_as_a_data_url() {
    let reference = ReferenceFile {
        bytes: vec![0xff, 0xd8, 0xff, 0x00],
        format: PictureFormat::Jpeg,
    };

    let json = received_json(PromptRequest {
        reference: Some(&reference),
        ..PLAIN
    })
    .await;

    let content = json!([
        { "type": "text", "text": PLAIN.user_prompt },
        { "type": "image_url", "image_url": { "url": "data:image/jpeg;base64,/9j/AA==" } },
    ]);
    assert_eq!(json["messages"][1]["content"], content);
}

#[tokio::test]
async fn answer_is_trimmed() {
    let engine = FakeEngine::start(&[]);
    let content = "\n\n A river between green hills, \"soft\" light \n";
    engine.behave(json!({ "chatContent": content })).await;

    let prompt = client(&engine).write_prompt(PLAIN).await;

    let expected = "A river between green hills, \"soft\" light";
    assert_eq!(prompt.as_deref(), Ok(expected));
}

#[tokio::test]
async fn unusable_answers_are_errors() {
    let engine = FakeEngine::start(&[]);
    let client = client(&engine);
    let cases = [
        (json!({ "chatContent": " \n" }), JobError::EmptyPrompt),
        // The fake sends null here, as basalt does.
        (json!({ "chatContent": "" }), JobError::EmptyPrompt),
        (json!({ "chatIsCutOff": true }), JobError::CutOffPrompt),
        (
            json!({ "chatStatus": 401 }),
            JobError::Refused(Engine::Basalt),
        ),
        (
            json!({ "chatStatus": 503 }),
            JobError::Refused(Engine::Basalt),
        ),
    ];

    for (behavior, expected) in cases {
        engine.behave(behavior).await;
        assert_eq!(client.write_prompt(PLAIN).await, Err(expected));
    }
}

#[tokio::test]
async fn ended_engine_is_unreachable() {
    let (address, _socket) = closed_address();
    let client = BasaltClient::new(&address, ApiKey::random().unwrap()).unwrap();

    let error = client.write_prompt(PLAIN).await.unwrap_err();

    assert_eq!(error, JobError::Unreachable(Engine::Basalt));
    assert!(error.to_string().contains("basalt 沒有回應"), "{error}");
}

#[tokio::test]
async fn answer_that_takes_too_long_is_a_timeout() {
    let engine = FakeEngine::start(&[]);
    engine.behave(json!({ "chatDelayMs": 50_000 })).await;
    let client = client(&engine);
    let writing = tokio::spawn(async move { client.write_prompt(PLAIN).await });
    while engine.received("/v1/chat/completions").await.is_empty() {
        tokio::time::sleep(Duration::from_millis(5)).await;
    }

    skip_time(Duration::from_secs(601)).await;

    let error = writing.await.unwrap().unwrap_err();
    assert_eq!(error, JobError::TimedOut(Engine::Basalt));
    assert!(error.to_string().contains("太久"), "{error}");
}
