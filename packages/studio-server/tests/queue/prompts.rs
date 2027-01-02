use studio_server::batch::queue::{ErrorKind, Work};
use studio_server::batch::{BatchStatus, PromptMode};
use studio_server::clients::JobError;
use studio_server::engine::Engine;
use studio_server::store::ReferenceStore;

use crate::support::{Studio, fixed};

fn generate_draft(studio: &Studio, count: u32) -> String {
    studio.direct_draft(|settings| {
        settings.prompt_mode = PromptMode::Generate;
        settings.prompt_count = count;
    })
}

fn texts(studio: &Studio, id: &str) -> Vec<String> {
    let prompts = studio.batch(id).prompts.into_iter();
    prompts.map(|prompt| prompt.text).collect()
}

#[tokio::test(start_paused = true)]
async fn ac_35_batch_that_writes_prompts_is_interrupted_after_a_restart() {
    let studio = Studio::new();
    studio.clients.hold();
    let id = generate_draft(&studio, 3);
    studio.queue.submit_batch(&id, Work::Prompts, None).unwrap();
    studio.clients.release(1);
    studio.wait_for_prompts(2).await;

    let studio = studio.restart();
    studio.recover(60).await;

    assert_eq!(studio.wait_until_interrupted(&id).await, "server 重新啟動");
    assert!(studio.started_engines().is_empty());
    studio.queue.resume_batch(&id).unwrap();
    studio.wait_until_review(&id).await;
    assert_eq!(texts(&studio, &id).len(), 3);
    assert_eq!(studio.clients.prompts().len(), 2);
}

#[tokio::test(start_paused = true)]
async fn ac_45_cancel_of_the_prompts_keeps_those_that_are_written() {
    let studio = Studio::new();
    studio.clients.hold();
    let id = generate_draft(&studio, 3);
    let settings = studio.batch(&id).settings;
    studio.queue.submit_batch(&id, Work::Prompts, None).unwrap();
    studio.wait_for_prompts(1).await;
    studio.queue.cancel_batch(&id).unwrap();
    assert_eq!(studio.status(&id), BatchStatus::Draft);

    studio.queue.submit_batch(&id, Work::Prompts, None).unwrap();
    studio.wait_for_prompts(2).await;
    studio.clients.release(1);
    studio.wait_for_prompts(3).await;
    studio.queue.cancel_batch(&id).unwrap();

    assert_eq!(studio.status(&id), BatchStatus::Review);
    assert_eq!(texts(&studio, &id).len(), 1);
    assert_eq!(studio.batch(&id).settings, settings);
}

#[tokio::test(start_paused = true)]
async fn ac_46_failure_keeps_every_prompt_of_the_list() {
    let studio = Studio::new();
    studio.clients.hold();
    let id = studio.review_batch(&["a lake", "a valley"]);
    let before = studio.batch(&id).prompts;
    studio.queue.regenerate_prompt(&id, "prompt-1").unwrap();
    studio.wait_for_prompts(1).await;

    studio.world.started()[0].process.lock().unwrap().exit_code = Some(7);

    let reason = studio.wait_until_interrupted(&id).await;
    assert!(reason.contains("basalt 自行結束"), "{reason}");
    assert_eq!(studio.batch(&id).prompts, before);
    assert_eq!(studio.restart().batch(&id).prompts, before);
}

#[tokio::test(start_paused = true)]
async fn regenerated_prompt_replaces_only_itself_and_keeps_its_template() {
    let studio = Studio::new();
    let id = studio.review_batch(&["a lake", "a valley"]);
    studio
        .edit(&id, |settings| {
            settings.user_prompt = "{a river|a river}".to_string();
            settings.dynamic_prompts = true;
            settings.dynamic_seed = fixed(5);
        })
        .unwrap();

    studio.queue.regenerate_prompt(&id, "prompt-1").unwrap();
    studio.wait_until_review(&id).await;

    assert_eq!(studio.clients.prompts(), ["a river"]);
    assert_eq!(texts(&studio, &id), ["a lake", "written landscape 1"]);
    assert_eq!(studio.batch(&id).prompts[1].id, "prompt-1");
    studio.drawn_image(&id).await;
    let images = studio.batch(&id).images;
    assert_eq!(images[0].record.template, "a lake");
    assert_eq!(images[0].record.dynamic_seed, None);
    assert_eq!(images[1].record.template, "{a river|a river}");
    assert_eq!(images[1].record.dynamic_seed.unwrap().get(), 5);
}

#[tokio::test(start_paused = true)]
async fn dynamic_prompt_is_expanded_for_every_written_prompt() {
    let studio = Studio::new();
    let id = generate_draft(&studio, 30);
    let change_seed = |seed| {
        studio.edit(&id, |settings| {
            settings.user_prompt = "{dawn|dusk}".to_string();
            settings.dynamic_prompts = true;
            settings.dynamic_seed = seed;
        })
    };
    change_seed(fixed(3)).unwrap();
    studio.queue.submit_batch(&id, Work::Prompts, None).unwrap();
    studio.wait_until_review(&id).await;
    let sent = studio.clients.prompts();
    assert_eq!(sent.len(), 30);
    assert!(sent.iter().all(|prompt| *prompt == sent[0]));

    change_seed(studio_server::batch::Seed::Random).unwrap();
    studio.queue.submit_batch(&id, Work::Prompts, None).unwrap();
    studio.wait_until_review(&id).await;

    let sent = &studio.clients.prompts()[30..];
    assert_eq!(sent.len(), 30);
    for expected in ["dawn", "dusk"] {
        assert!(sent.iter().any(|prompt| prompt == expected));
    }
    assert_eq!(texts(&studio, &id).len(), 30);
}

#[tokio::test(start_paused = true)]
async fn submissions_that_make_no_sense_are_refused() {
    let studio = Studio::new();
    let direct = studio.direct_draft(|_| {});
    let empty = generate_draft(&studio, 2);
    let broken = generate_draft(&studio, 2);
    studio
        .edit(&broken, |settings| {
            settings.user_prompt = "a lake {dawn".to_string();
            settings.dynamic_prompts = true;
        })
        .unwrap();
    let cases = [
        (&direct, Work::Prompts, "不產生提示詞"),
        (&empty, Work::Images, "還沒有提示詞"),
        (&broken, Work::Prompts, "使用者提示詞第 8 個字"),
    ];
    for (id, work, message) in cases {
        let error = studio.queue.submit_batch(id, work, None).unwrap_err();
        assert_eq!(error.kind, ErrorKind::Invalid);
        assert!(error.message.contains(message), "{error}");
        assert_eq!(studio.status(id), BatchStatus::Draft);
    }
    let review = studio.review_batch(&["a lake"]);
    let error = studio.queue.regenerate_prompt(&review, "x").unwrap_err();
    assert_eq!(error.kind, ErrorKind::NotFound);
    assert!(studio.started_engines().is_empty());
}

#[tokio::test(start_paused = true)]
async fn refused_prompt_interrupts_with_the_text_of_the_client() {
    let studio = Studio::new();
    studio.clients.fail_with(Some(JobError::CutOffPrompt));
    let id = generate_draft(&studio, 2);

    studio.queue.submit_batch(&id, Work::Prompts, None).unwrap();

    let reason = studio.wait_until_interrupted(&id).await;
    assert_eq!(reason, JobError::CutOffPrompt.to_string());
    assert_eq!(studio.clients.prompts().len(), 1);
    assert_eq!(studio.started_engines(), [Engine::Basalt]);
}

#[tokio::test(start_paused = true)]
async fn reference_image_is_sent_with_every_prompt() {
    let studio = Studio::new();
    let picture = b"\x89PNG\r\n\x1a\n a lake";
    let store = ReferenceStore::open(&studio.data_dir()).unwrap();
    let reference = store.save("lake.png", picture).unwrap();
    let id = generate_draft(&studio, 2);
    studio
        .edit(&id, |settings| settings.reference = Some(reference))
        .unwrap();

    studio.queue.submit_batch(&id, Work::Prompts, None).unwrap();
    studio.wait_until_review(&id).await;

    let expected = Some(picture.to_vec());
    assert_eq!(studio.clients.references(), [expected.clone(), expected]);
}
