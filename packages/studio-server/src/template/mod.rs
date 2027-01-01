mod parser;
mod wildcards;

use std::fmt;
use std::sync::Arc;

use crate::seeded_random::SeededRandom;

pub use wildcards::{WildcardError, WildcardFiles, WildcardSource};

/// A checked prompt. Expanding it cannot fail.
pub struct Template {
    sequence: Sequence,
}

/// Leaves the content out, because printing shared wildcards at every use can fill the memory.
impl fmt::Debug for Template {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Template").finish_non_exhaustive()
    }
}

struct Sequence {
    parts: Vec<Part>,
    /// Upper limit of the characters and nested parts that one expansion goes through.
    max_size: usize,
}

enum Part {
    Text(String),
    Choice(Vec<WeightedOption>),
    Wildcard(Arc<Vec<Sequence>>),
}

struct WeightedOption {
    weight: f64,
    sequence: Sequence,
}

/// `position` is a UTF-16 index in the text that the user typed.
#[derive(Debug, PartialEq)]
pub struct TemplateError {
    pub message: String,
    pub position: usize,
}

impl fmt::Display for TemplateError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.message)
    }
}

impl std::error::Error for TemplateError {}

/// With `dynamic_prompts` off, every expansion of the result is `text` itself.
pub fn prepare(
    text: &str,
    dynamic_prompts: bool,
    wildcards: &dyn WildcardSource,
) -> Result<Template, TemplateError> {
    let sequence = if dynamic_prompts {
        parser::parse(text, wildcards)?
    } else {
        Sequence {
            parts: vec![Part::Text(text.to_string())],
            max_size: text.len(),
        }
    };
    Ok(Template { sequence })
}

impl Template {
    /// The same seed always gives the same text.
    pub fn expand(&self, seed: u64) -> String {
        let mut random = SeededRandom::new(seed);
        let mut output = String::new();
        self.sequence.expand(&mut random, &mut output);
        output
    }
}

impl Sequence {
    fn expand(&self, random: &mut SeededRandom, output: &mut String) {
        for part in &self.parts {
            match part {
                Part::Text(text) => output.push_str(text),
                Part::Choice(options) => pick_option(options, random).expand(random, output),
                Part::Wildcard(lines) => pick_line(lines, random).expand(random, output),
            }
        }
    }
}

fn pick_option<'a>(options: &'a [WeightedOption], random: &mut SeededRandom) -> &'a Sequence {
    let total: f64 = options.iter().map(|option| option.weight).sum();
    let mut rest = random.fraction() * total;
    for option in options {
        rest -= option.weight;
        if rest < 0.0 {
            return &option.sequence;
        }
    }
    // Reached when all weights are 0.
    &options[0].sequence
}

fn pick_line<'a>(lines: &'a [Sequence], random: &mut SeededRandom) -> &'a Sequence {
    &lines[random.index(lines.len())]
}
