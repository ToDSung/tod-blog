use std::collections::HashMap;
use std::sync::Arc;

use super::{Part, Sequence, TemplateError, WeightedOption, WildcardSource};

const MAX_DEPTH: usize = 10;

/// Without this limit, files that use each other several times per line expand to gigabytes.
const MAX_SIZE: usize = 100_000;

pub(super) fn parse(text: &str, wildcards: &dyn WildcardSource) -> Result<Sequence, TemplateError> {
    let mut library = Library {
        source: wildcards,
        parsed: HashMap::new(),
    };
    let mut parser = Parser {
        text,
        at: 0,
        error_prefix: String::new(),
        library: &mut library,
    };
    parser.read_sequence(0, false)
}

struct Library<'source> {
    source: &'source dyn WildcardSource,
    /// By name and depth, so that files that use each other are not parsed again for every use.
    parsed: HashMap<(String, usize), Arc<Vec<Sequence>>>,
}

struct Parser<'text, 'library, 'source> {
    text: &'text str,
    /// Byte index of the next character.
    at: usize,
    error_prefix: String,
    library: &'library mut Library<'source>,
}

impl<'text> Parser<'text, '_, '_> {
    fn rest(&self) -> &'text str {
        &self.text[self.at..]
    }

    fn error(&self, message: &str, at: usize) -> TemplateError {
        TemplateError {
            message: format!("{}{message}", self.error_prefix),
            position: self.utf16_position(at),
        }
    }

    fn utf16_position(&self, at: usize) -> usize {
        self.text[..at].encode_utf16().count()
    }

    fn check_depth(&self, depth: usize) -> Result<(), TemplateError> {
        if depth > MAX_DEPTH {
            return Err(self.error(&format!("巢狀超過 {MAX_DEPTH} 層"), self.at));
        }
        Ok(())
    }

    fn read_sequence(&mut self, depth: usize, in_choice: bool) -> Result<Sequence, TemplateError> {
        let mut parts = Vec::new();
        let mut max_size = 0;
        while let Some(character) = self.rest().chars().next() {
            let start = self.at;
            let (part, size) = match character {
                '|' | '}' if in_choice => break,
                '}' => return Err(self.error("右大括號沒有對應的左大括號", start)),
                '{' => self.read_choice(depth + 1)?,
                _ if self.rest().starts_with("__") => self.read_wildcard(depth + 1)?,
                _ => self.read_text(in_choice),
            };
            parts.push(part);
            max_size += size;
            if max_size > MAX_SIZE {
                return Err(self.error(&format!("展開後可能超過 {MAX_SIZE} 字"), start));
            }
        }
        Ok(Sequence { parts, max_size })
    }

    fn read_text(&mut self, in_choice: bool) -> (Part, usize) {
        let rest = self.rest();
        let mut text = rest;
        let mut size = 0;
        for (index, character) in rest.char_indices() {
            let is_syntax = matches!(character, '{' | '}')
                || (in_choice && character == '|')
                || rest[index..].starts_with("__");
            if is_syntax {
                text = &rest[..index];
                break;
            }
            size += 1;
        }
        self.at += text.len();
        (Part::Text(text.to_string()), size)
    }

    fn read_choice(&mut self, depth: usize) -> Result<(Part, usize), TemplateError> {
        self.check_depth(depth)?;
        let start = self.at;
        let mut options = Vec::new();
        loop {
            // Skips the `{` or the `|` before the option.
            self.at += 1;
            let weight = self.read_weight();
            let sequence = self.read_sequence(depth, true)?;
            options.push(WeightedOption { weight, sequence });
            if !self.rest().starts_with('|') {
                break;
            }
        }
        if !self.rest().starts_with('}') {
            return Err(self.error("左大括號沒有對應的右大括號", start));
        }
        self.at += 1;

        let size = 1 + largest_size(options.iter().map(|option| &option.sequence));
        Ok((Part::Choice(options), size))
    }

    /// Without a valid weight the text stays part of the option, which then weighs 1.
    fn read_weight(&mut self) -> f64 {
        let text = self.rest().trim_start();
        let number_length = text
            .find(|character: char| !character.is_ascii_digit() && character != '.')
            .unwrap_or(text.len());
        let (number, after_number) = text.split_at(number_length);
        match (parse_weight(number), after_number.strip_prefix("::")) {
            (Some(weight), Some(option)) => {
                self.at = self.text.len() - option.len();
                weight
            }
            _ => 1.0,
        }
    }

    fn read_wildcard(&mut self, depth: usize) -> Result<(Part, usize), TemplateError> {
        self.check_depth(depth)?;
        let Some((name, _)) = self.rest()[2..].split_once("__") else {
            return Err(self.error("雙底線沒有成對", self.at));
        };
        let lines = self.load_wildcard(name, depth)?;
        self.at += name.len() + 4;

        let size = 1 + largest_size(lines.iter());
        Ok((Part::Wildcard(lines), size))
    }

    fn load_wildcard(
        &mut self,
        name: &str,
        depth: usize,
    ) -> Result<Arc<Vec<Sequence>>, TemplateError> {
        let key = (name.to_string(), depth);
        if let Some(lines) = self.library.parsed.get(&key) {
            return Ok(Arc::clone(lines));
        }

        let file_text = self
            .library
            .source
            .read(name)
            .map_err(|error| self.error(&error.message(name), self.at))?;
        let lines = self.parse_lines(name, &file_text, depth)?;
        if lines.is_empty() {
            return Err(self.error(&format!("wildcard 檔案「{name}」沒有內容"), self.at));
        }

        let lines = Arc::new(lines);
        self.library.parsed.insert(key, Arc::clone(&lines));
        Ok(lines)
    }

    fn parse_lines(
        &mut self,
        name: &str,
        file_text: &str,
        depth: usize,
    ) -> Result<Vec<Sequence>, TemplateError> {
        let wildcard_position = self.utf16_position(self.at);
        let mut lines = Vec::new();
        for (index, line) in file_text.lines().enumerate() {
            if line.trim().is_empty() {
                continue;
            }
            let mut line_parser = Parser {
                text: line,
                at: 0,
                error_prefix: format!("wildcard 檔案「{name}」第 {} 行：", index + 1),
                library: self.library,
            };
            let sequence =
                line_parser
                    .read_sequence(depth, false)
                    .map_err(|error| TemplateError {
                        message: error.message,
                        position: wildcard_position,
                    })?;
            lines.push(sequence);
        }
        Ok(lines)
    }
}

/// Accepts `3` and `0.5`, but not `3.` or `.5`. `number` has only digits and dots.
fn parse_weight(number: &str) -> Option<f64> {
    let groups: Vec<&str> = number.split('.').collect();
    if groups.len() > 2 || groups.contains(&"") {
        return None;
    }
    number.parse().ok()
}

fn largest_size<'a>(sequences: impl Iterator<Item = &'a Sequence>) -> usize {
    sequences
        .map(|sequence| sequence.max_size)
        .max()
        .unwrap_or(0)
}
