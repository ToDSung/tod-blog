use super::{BatchQueue, QueueError};
use crate::lora::LoraMenuContent;

/// The LoRA menus. A batch in the queue has its own copy, so no change here reaches it.
impl BatchQueue {
    /// Returns the id of the new menu.
    pub fn create_menu(&self) -> Result<String, QueueError> {
        self.change(|data| Ok(data.menus.create()?))
    }

    /// Returns the id of the copy.
    pub fn duplicate_menu(&self, menu_id: &str) -> Result<String, QueueError> {
        self.change(|data| Ok(data.menus.duplicate(menu_id)?))
    }

    pub fn rename_menu(&self, menu_id: &str, name: &str) -> Result<(), QueueError> {
        self.change(|data| Ok(data.menus.rename(menu_id, name)?))
    }

    /// Takes the id of every readable menu, in the new order.
    pub fn reorder_menus(&self, menu_ids: &[String]) -> Result<(), QueueError> {
        self.change(|data| Ok(data.menus.reorder(menu_ids)?))
    }

    pub fn save_menu(&self, menu_id: &str, content: LoraMenuContent) -> Result<(), QueueError> {
        self.change(|data| Ok(data.menus.save_content(menu_id, content, &data.loras)?))
    }

    /// Also removes the menu from every batch that has no copy of its menus (FR-9.6).
    pub fn delete_menu(&self, menu_id: &str) -> Result<(), QueueError> {
        self.change(|data| {
            data.menus.delete(menu_id)?;
            let without_copy = data.batches.batches().iter();
            let without_copy = without_copy.filter(|batch| batch.applied_menus.is_none());
            for mut batch in without_copy.cloned().collect::<Vec<_>>() {
                let before = batch.clone();
                for settings in batch.all_image_settings_mut() {
                    data.remove_deleted_menus(settings);
                }
                if batch != before {
                    // The store logs a failure. The id that stays then has no menu, so it is ignored.
                    let _ = data.batches.save(batch);
                }
            }
            Ok(())
        })
    }

    /// Finds the LoRA files that were added or removed since the last scan.
    pub fn rescan_loras(&self) -> Result<(), QueueError> {
        let loras = self.shared.lora_folders.scan();
        let loras = loras.map_err(|error| QueueError::conflict(error.to_string()))?;
        self.change(|data| {
            data.loras = loras;
            Ok(())
        })
    }
}
