use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum BatchStatus {
    Draft,
    Prompting {
        #[serde(deserialize_with = "Option::deserialize")]
        regenerating_id: Option<String>,
    },
    Review,
    Queued {
        #[serde(flatten)]
        pending: PendingWork,
    },
    Generating {
        sampling_step: u32,
        stage: Stage,
    },
    Paused {
        since: String,
        #[serde(flatten)]
        pending: PendingWork,
    },
    Interrupted {
        reason: String,
        #[serde(flatten)]
        pending: PendingWork,
    },
    Done,
    Cancelled,
}

/// What a waiting or stopped batch still has to do.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "work",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum PendingWork {
    /// `regenerating_id` names the one prompt to replace. `None` means the whole list.
    Prompts {
        #[serde(deserialize_with = "Option::deserialize")]
        regenerating_id: Option<String>,
    },
    Images,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Stage {
    First,
    Second,
}

impl BatchStatus {
    pub fn pending_work(&self) -> Option<PendingWork> {
        match self {
            BatchStatus::Prompting { regenerating_id } => Some(PendingWork::Prompts {
                regenerating_id: regenerating_id.clone(),
            }),
            BatchStatus::Generating { .. } => Some(PendingWork::Images),
            BatchStatus::Queued { pending }
            | BatchStatus::Paused { pending, .. }
            | BatchStatus::Interrupted { pending, .. } => Some(pending.clone()),
            BatchStatus::Draft
            | BatchStatus::Review
            | BatchStatus::Done
            | BatchStatus::Cancelled => None,
        }
    }
}
