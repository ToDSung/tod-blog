use serde::Serialize;

use super::BatchQueue;
use crate::batch::{BatchStatus, BatchView};
use crate::lora::MarkedLoraMenu;
use crate::store::PromptTemplate;

/// The part of `StudioData` in `packages/studio/api/types.ts` that the queue owns.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    /// Newest first.
    pub batches: Vec<BatchView>,
    pub loras: Vec<String>,
    /// In the order in which they apply.
    pub menus: Vec<MarkedLoraMenu>,
    /// Ids of the batches that hold or wait for an engine, first in line first.
    pub queue: Vec<String>,
    /// Sorted by name.
    pub templates: Vec<PromptTemplate>,
}

impl BatchQueue {
    pub fn snapshot(&self) -> Snapshot {
        let data = self.lock();
        let batches = data.batches.batches().iter().map(|batch| {
            let images = data.images.images_of(&batch.id);
            let images = images.into_iter().map(|image| image.view()).collect();
            let mut view = batch.view(images, &data.loras);
            let has_turn = data.queue.first() == Some(&batch.id);
            if let (BatchStatus::Generating { .. }, Some(progress), true) =
                (&view.status, data.progress, has_turn)
            {
                view.status = BatchStatus::Generating {
                    sampling_step: progress.step,
                    stage: progress.stage,
                };
            }
            view
        });
        let menus = data.menus.menus();
        Snapshot {
            batches: batches.collect(),
            loras: data.loras.iter().cloned().collect(),
            menus: menus.map(|menu| menu.mark_missing(&data.loras)).collect(),
            queue: data.queue.clone(),
            templates: data.templates.templates().to_vec(),
        }
    }
}
