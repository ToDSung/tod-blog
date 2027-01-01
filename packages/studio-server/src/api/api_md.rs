//! Keeps the examples in `API.md` true.

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::Health;
use super::answer::{Created, Problem};
use super::batches::{NewName, Submission};
use super::engine::StartRequest;
use super::events::BatchProgress;
use super::menus::MenuOrder;
use super::prompts::{PreviewRequest, PromptFileText};
use super::views::{ModelSetView, ResourcesView};
use crate::batch::queue::{PromptPreview, Restored};
use crate::batch::{BatchContent, BatchView, ReferenceImage};
use crate::engine::EngineState;
use crate::lora::{LoraMenuContent, MarkedLoraMenu};
use crate::store::{PromptFile, PromptTemplate, PromptTemplateContent};

const API_MD: &str = include_str!("../../API.md");

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct FullMessage {
    revision: u64,
    batches: Vec<BatchView>,
    clears_on_exit: bool,
    engine: EngineState,
    loras: Vec<String>,
    menus: Vec<MarkedLoraMenu>,
    model_sets: Vec<ModelSetView>,
    progress: Option<BatchProgress>,
    queue: Vec<String>,
    resources: ResourcesView,
    samplers: Vec<String>,
    schedulers: Vec<String>,
    templates: Vec<PromptTemplate>,
}

#[derive(Serialize, Deserialize)]
struct ProgressMessage {
    revision: u64,
    progress: Option<BatchProgress>,
}

/// The type must read the example, and write it back without a missing or an extra field.
fn check<T: Serialize + DeserializeOwned>(json: &str) {
    let value: Value = serde_json::from_str(json).unwrap();
    let parsed: T = serde_json::from_str(json).unwrap_or_else(|error| panic!("{error}: {json}"));
    assert_eq!(serde_json::to_value(parsed).unwrap(), value);
}

type Check = fn(&str);

/// One entry for each example, in the order of the document.
const EXAMPLES: [(&str, Check); 28] = [
    ("錯誤", check::<Problem>),
    ("GET /api/events", check::<FullMessage>),
    ("GET /api/events", check::<ProgressMessage>),
    ("GET /api/engine", check::<EngineState>),
    ("POST /api/engine/start", check::<StartRequest>),
    ("POST /api/engine/start", check::<EngineState>),
    ("POST /api/engine/stop", check::<EngineState>),
    ("POST /api/engine/retry", check::<EngineState>),
    ("GET /api/engine/output", check::<Vec<String>>),
    ("POST /api/batches", check::<Created>),
    ("PUT /api/batches/{batchId}", check::<BatchContent>),
    ("PUT /api/batches/{batchId}/name", check::<NewName>),
    ("POST /api/batches/{batchId}/submit", check::<Submission>),
    ("POST /api/prompts/preview", check::<PreviewRequest>),
    ("POST /api/prompts/preview", check::<PromptPreview>),
    ("POST /api/prompts/preview", check::<PromptPreview>),
    ("GET /api/prompt-files", check::<Vec<PromptFile>>),
    ("GET /api/prompt-files/{fileId}", check::<PromptFileText>),
    ("PUT /api/templates", check::<PromptTemplateContent>),
    ("POST /api/references", check::<ReferenceImage>),
    ("POST /api/menus", check::<Created>),
    ("PUT /api/menus/order", check::<MenuOrder>),
    ("PUT /api/menus/{menuId}", check::<LoraMenuContent>),
    ("PUT /api/menus/{menuId}/name", check::<NewName>),
    ("POST /api/menus/{menuId}/duplicate", check::<Created>),
    ("POST /api/images/{imageId}/redraw", check::<Created>),
    ("POST /api/images/{imageId}/restore", check::<Restored>),
    ("GET /api/health", check::<Health>),
];

/// Each JSON example with the heading above it.
fn examples() -> Vec<(String, String)> {
    let mut examples = Vec::new();
    let mut heading = String::new();
    let mut lines = API_MD.lines();
    while let Some(line) = lines.next() {
        if let Some(text) = line.strip_prefix("### ") {
            heading = text.trim_matches('`').to_string();
        }
        if line == "```json" {
            let json: Vec<&str> = lines.by_ref().take_while(|line| *line != "```").collect();
            examples.push((heading.clone(), json.join("\n")));
        }
    }
    examples
}

#[test]
fn every_json_example_is_valid_for_its_endpoint() {
    let examples = examples();
    let headings: Vec<&str> = examples.iter().map(|(heading, _)| &heading[..]).collect();
    let expected: Vec<&str> = EXAMPLES.iter().map(|(heading, _)| *heading).collect();
    assert_eq!(headings, expected);

    for ((_, json), (_, check)) in examples.iter().zip(EXAMPLES) {
        check(json);
    }
}
