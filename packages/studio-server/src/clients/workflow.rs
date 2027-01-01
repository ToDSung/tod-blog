use serde_json::{Map, Value, json};

use crate::batch::{SeedValue, Stage, Upscale};
use crate::lora::AppliedLora;

/// Everything that decides how one image looks. It has no field for a reference image, because
/// ComfyUI must never get one (spec D13).
#[derive(Debug, Clone, PartialEq)]
pub struct ImageJob {
    /// After the expansion of dynamic prompts.
    pub prompt: String,
    pub negative_prompt: String,
    /// Of the first stage, as the height is.
    pub width: u32,
    pub height: u32,
    /// Both stages use the same seed, text encoder and VAE.
    pub seed: SeedValue,
    pub text_encoder: String,
    pub vae: String,
    pub first_stage: StageJob,
    pub second_stage: Option<SecondStageJob>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct StageJob {
    pub diffusion_model: String,
    /// In the order in which they apply. Check every name with `LoraFolders::check` first.
    pub loras: Vec<AppliedLora>,
    pub steps: u32,
    pub cfg: f64,
    pub sampler: String,
    pub scheduler: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct SecondStageJob {
    pub stage: StageJob,
    pub upscale: Upscale,
    pub denoise: f64,
}

/// An `ImageJob` as the graph that ComfyUI runs.
pub struct Workflow {
    nodes: Map<String, Value>,
    samplers: Vec<(String, Stage)>,
}

/// The first output of a node, as the input of another node names it.
type Link = Value;

struct Conditioning {
    seed: u64,
    positive: Link,
    negative: Link,
}

impl Workflow {
    /// `file_prefix` must differ for every image. ComfyUI skips `SaveImage` when it has seen the
    /// whole graph before, and then names a file that is no longer there.
    pub fn new(job: &ImageJob, file_prefix: &str) -> Self {
        let mut workflow = Self {
            nodes: Map::new(),
            samplers: Vec::new(),
        };
        let clip = workflow.add(
            "CLIPLoader",
            json!({ "clip_name": job.text_encoder, "type": "qwen_image" }),
        );
        let vae = workflow.add("VAELoader", json!({ "vae_name": job.vae }));
        let conditioning = Conditioning {
            seed: job.seed.get(),
            positive: workflow.add(
                "CLIPTextEncode",
                json!({ "text": job.prompt, "clip": clip }),
            ),
            negative: workflow.add(
                "CLIPTextEncode",
                json!({ "text": job.negative_prompt, "clip": clip }),
            ),
        };
        let empty = workflow.add(
            "EmptyLatentImage",
            json!({ "width": job.width, "height": job.height, "batch_size": 1 }),
        );
        let mut latent =
            workflow.add_stage(Stage::First, &job.first_stage, &conditioning, empty, 1.0);
        if let Some(second) = &job.second_stage {
            if second.upscale != Upscale::None {
                latent = workflow.add(
                    "LatentUpscaleBy",
                    json!({
                        "samples": latent,
                        "upscale_method": "bicubic",
                        "scale_by": second.upscale.factor(),
                    }),
                );
            }
            latent = workflow.add_stage(
                Stage::Second,
                &second.stage,
                &conditioning,
                latent,
                second.denoise,
            );
        }
        let image = workflow.add("VAEDecode", json!({ "samples": latent, "vae": vae }));
        workflow.add(
            "SaveImage",
            json!({ "images": image, "filename_prefix": file_prefix }),
        );
        workflow
    }

    pub fn graph(&self) -> &Map<String, Value> {
        &self.nodes
    }

    /// `None` when the node does not sample.
    pub fn stage_of(&self, node_id: &str) -> Option<Stage> {
        let (_, stage) = self.samplers.iter().find(|(id, _)| id == node_id)?;
        Some(*stage)
    }

    fn add_stage(
        &mut self,
        stage: Stage,
        job: &StageJob,
        conditioning: &Conditioning,
        latent: Link,
        denoise: f64,
    ) -> Link {
        let mut model = self.add(
            "UNETLoader",
            json!({ "unet_name": job.diffusion_model, "weight_dtype": "default" }),
        );
        for lora in &job.loras {
            model = self.add(
                "LoraLoaderModelOnly",
                json!({
                    "model": model,
                    "lora_name": lora.lora,
                    "strength_model": lora.weight,
                }),
            );
        }
        let samples = self.add(
            "KSampler",
            json!({
                "model": model,
                "seed": conditioning.seed,
                "steps": job.steps,
                "cfg": job.cfg,
                "sampler_name": job.sampler,
                "scheduler": job.scheduler,
                "positive": conditioning.positive,
                "negative": conditioning.negative,
                "latent_image": latent,
                "denoise": denoise,
            }),
        );
        self.samplers.push((self.nodes.len().to_string(), stage));
        samples
    }

    fn add(&mut self, class_type: &str, inputs: Value) -> Link {
        let id = (self.nodes.len() + 1).to_string();
        let link = json!([id, 0]);
        let node = json!({ "class_type": class_type, "inputs": inputs });
        self.nodes.insert(id, node);
        link
    }
}
