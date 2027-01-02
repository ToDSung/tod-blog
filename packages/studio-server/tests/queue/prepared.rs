//! A draft, an image and an interrupted batch that an earlier server accepted.

use studio_server::config::Config;

use crate::support::{DUSK, MIST, Studio};

pub struct Prepared {
    pub studio: Studio,
    pub draft: String,
    pub image: String,
    pub interrupted: String,
}

/// All three use `light\dusk` in the second stage.
pub async fn prepare(width: u32) -> Prepared {
    let studio = Studio::new();
    let [first, second] = [MIST, DUSK].map(|lora| studio.menu(&[(lora, 1.0)]));
    let create = || {
        studio.direct_draft(|settings| {
            settings.image.width = width;
            settings.image.height = 1280;
            settings.image.first_stage.menu_ids = vec![first.clone()];
            settings.image.second_stage.enabled = true;
            settings.image.second_stage.stage.menu_ids = vec![second.clone()];
        })
    };
    let [draft, drawn, interrupted] = [create(), create(), create()];
    let image = studio.drawn_image(&drawn).await;
    studio.clients.hold();
    studio.submit_images(&interrupted);
    studio.wait_for_jobs(2).await;
    Prepared {
        studio,
        draft,
        image,
        interrupted,
    }
}

impl Prepared {
    pub fn restart_with(&mut self, change: impl FnOnce(&mut Config)) {
        self.studio = self.studio.restart_with(change);
    }
}

pub fn exclude_light(config: &mut Config) {
    let dir = config.lora_dirs[0].join("light");
    config.lora_exclude_dirs.push(dir);
}
