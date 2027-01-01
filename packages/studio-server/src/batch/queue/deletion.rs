use super::data::Data;
use super::edit::wrong_status;
use super::{BatchQueue, QueueError};
use crate::batch::{Batch, BatchStatus};

/// Shown when the deletion of a batch stopped half-way.
const NOT_DELETED: &str = "刪除沒有完成，部分圖片已經刪除。請再刪除一次";

/// Nothing here can be undone.
impl BatchQueue {
    /// Deletes the batch with its images and a reference image that no other batch uses.
    /// After a failure the batch is still there, and the same call finishes the work. Only a
    /// reference image that cannot be deleted stays without a batch, and the log names it.
    pub fn delete_batch(&self, batch_id: &str) -> Result<(), QueueError> {
        self.change(|data| {
            let batch = data.batches.get(batch_id)?.clone();
            match batch.status {
                BatchStatus::Draft
                | BatchStatus::Review
                | BatchStatus::Interrupted { .. }
                | BatchStatus::Done
                | BatchStatus::Cancelled => {}
                BatchStatus::Prompting { .. }
                | BatchStatus::Queued { .. }
                | BatchStatus::Generating { .. }
                | BatchStatus::Paused { .. } => return Err(wrong_status(&batch, "刪除")),
            }
            self.delete_images_of(data, &batch)?;
            // Before the reference image, so that no batch ever lacks the one it names.
            data.batches.delete(batch_id)?;
            data.ignored_warnings.remove(batch_id);
            self.delete_unused_reference(data, &batch);
            for file in data.images.unreadable_files() {
                tracing::warn!(
                    "{} is unreadable and could belong to the deleted batch {batch_id}, so it \
                     stays with its picture",
                    file.path
                );
            }
            Ok(())
        })
    }

    /// The batch stays, also without its last image.
    pub fn delete_image(&self, image_id: &str) -> Result<(), QueueError> {
        self.change(|data| {
            let image = data.images.get(image_id)?;
            let batch = data.batches.get(&image.file.batch_id)?;
            // In every other status the server would draw the image again.
            if !matches!(batch.status, BatchStatus::Done | BatchStatus::Cancelled) {
                return Err(wrong_status(batch, "刪除圖片"));
            }
            self.delete_images(data, [image_id.to_string()])
        })
    }

    fn delete_images_of(&self, data: &mut Data, batch: &Batch) -> Result<(), QueueError> {
        let images = data.images.images_of(&batch.id).into_iter();
        let ids: Vec<String> = images.map(|image| image.id.clone()).collect();
        if ids.is_empty() {
            return Ok(());
        }
        // First, so that a batch which has lost a part of its images does not look finished.
        data.batches.mark_partly_deleted(&batch.id, NOT_DELETED)?;
        self.delete_images(data, ids)
    }

    /// Always counts as a change, because a failure can come after the first deleted file.
    fn delete_images(
        &self,
        data: &mut Data,
        ids: impl IntoIterator<Item = String>,
    ) -> Result<(), QueueError> {
        let result = ids.into_iter().try_for_each(|id| data.images.delete(&id));
        self.shared.changes.send_modify(|count| *count += 1);
        Ok(result?)
    }

    /// Call this after the deletion of the batch.
    fn delete_unused_reference(&self, data: &Data, batch: &Batch) {
        let Some(reference) = &batch.settings.reference else {
            return;
        };
        let uses_it = |other: &Batch| {
            let used = other.settings.reference.as_ref();
            used.is_some_and(|used| used.id == reference.id)
        };
        // The user can still repair an unreadable batch, and it could use the picture.
        let is_kept = !data.batches.unreadable_files().is_empty()
            || data.batches.batches().iter().any(uses_it);
        if !is_kept {
            // The store logs a failure.
            let _ = self.shared.references.delete(&reference.id);
        }
    }
}
