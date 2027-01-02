use std::cell::RefCell;
use std::collections::{BTreeSet, HashMap, HashSet};
use std::time::{Duration, Instant};

use studio_server::template::{Template, TemplateError, WildcardError, WildcardSource, prepare};

struct InventedFiles(HashMap<String, String>);

impl WildcardSource for InventedFiles {
    fn read(&self, name: &str) -> Result<String, WildcardError> {
        self.0.get(name).cloned().ok_or(WildcardError::NotFound)
    }
}

fn files(entries: &[(&str, &str)]) -> InventedFiles {
    let entries = entries
        .iter()
        .map(|(name, text)| (name.to_string(), text.to_string()));
    InventedFiles(entries.collect())
}

fn template(text: &str) -> Template {
    prepare(text, true, &files(&[])).unwrap()
}

fn error(text: &str, wildcards: &InventedFiles) -> TemplateError {
    prepare(text, true, wildcards).unwrap_err()
}

fn assert_error(text: &str, wildcards: &InventedFiles, message: &str, position: usize) {
    let expected = TemplateError {
        message: message.to_string(),
        position,
    };
    assert_eq!(error(text, wildcards), expected, "{text}");
}

fn results(template: &Template) -> BTreeSet<String> {
    (0..300).map(|seed| template.expand(seed)).collect()
}

fn set(texts: &[&str]) -> BTreeSet<String> {
    texts.iter().map(|text| text.to_string()).collect()
}

fn nested_choices(levels: usize) -> String {
    format!("{}x{}", "{".repeat(levels), "}".repeat(levels))
}

#[test]
fn ac_17_switched_off_keeps_the_text() {
    for text in ["", "{a|b} {3::a|b} __weather__", "} {{ | __ 😀\r\n  結尾 "] {
        let template = prepare(text, false, &files(&[("weather", "初雪")])).unwrap();
        for seed in 0..20 {
            assert_eq!(template.expand(seed), text);
        }
    }
}

#[test]
fn ac_18_same_seed_gives_the_same_text() {
    let wildcards = files(&[("weather", "初雪\n晨霧\n{細雨|陣雨}")]);
    let text = "{貓|狗|兔}在{2::窗邊|屋頂}，__weather__";
    let first = prepare(text, true, &wildcards).unwrap();
    let second = prepare(text, true, &wildcards).unwrap();

    for seed in [0, 1, 42, u64::MAX] {
        assert_eq!(first.expand(seed), first.expand(seed));
        assert_eq!(first.expand(seed), second.expand(seed));
    }
    assert!(results(&first).len() > 10);
}

/// Saved batches rely on these values. Do not adapt them when an upgrade changes them.
#[test]
fn ac_18_expansions_stay_the_same_after_an_upgrade() {
    let template = template("{0|1|2|3|4|5|6|7|8|9}{0|1|2|3|4|5|6|7|8|9}{0|1|2|3|4|5|6|7|8|9}");

    let expansions = [0, 1, 42, u64::MAX].map(|seed| template.expand(seed));

    assert_eq!(expansions, ["706", "509", "785", "506"]);
}

#[test]
fn ac_19_weights_decide_how_often_an_option_is_picked() {
    for text in ["{3::a|b}", "{ 3::a|1::b}", "{1.5::a|0.5::b}"] {
        let template = template(text);
        let count = (0..1000)
            .filter(|seed| template.expand(*seed) == "a")
            .count();
        assert!((700..=800).contains(&count), "{text}: {count}");
    }
}

#[test]
fn ac_19_weight_0_is_never_picked() {
    assert_eq!(results(&template("{0::a|b|0::c}")), set(&["b"]));
}

#[test]
fn ac_19_first_option_is_picked_when_all_weights_are_0() {
    assert_eq!(results(&template("{0::a|0::b}")), set(&["a"]));
}

#[test]
fn ac_19_text_that_is_not_a_weight_stays_in_the_option() {
    for (text, expected) in [
        ("{.5::a}", ".5::a"),
        ("{3.::a}", "3.::a"),
        ("{1.2.3::a}", "1.2.3::a"),
        ("{-1::a}", "-1::a"),
        ("{3 ::a}", "3 ::a"),
        ("{3:a}", "3:a"),
        ("{3::4::a}", "4::a"),
        ("{3:: a }", " a "),
        ("{ a }", " a "),
    ] {
        assert_eq!(template(text).expand(0), expected, "{text}");
    }
}

#[test]
fn ac_20_nested_syntax_and_wildcards_are_expanded() {
    let wildcards = files(&[
        ("weather", "初雪\n\n  \n晨霧\n{細雨|__strong/rain__}\n"),
        ("strong/rain", "暴雨"),
    ]);
    let template = prepare("{貓|{狗|兔}}，__weather__", true, &wildcards).unwrap();

    let mut expected = BTreeSet::new();
    for animal in ["貓", "狗", "兔"] {
        for weather in ["初雪", "晨霧", "細雨", "暴雨"] {
            expected.insert(format!("{animal}，{weather}"));
        }
    }
    assert_eq!(results(&template), expected);
}

#[test]
fn ac_20_empty_options_give_empty_text() {
    assert_eq!(results(&template("a{|b}c")), set(&["ac", "abc"]));
    assert_eq!(results(&template("a{}c")), set(&["ac"]));
}

#[test]
fn ac_20_text_without_syntax_is_kept() {
    for text in ["", "a|b_c: 3::d\n😀 "] {
        assert_eq!(template(text).expand(0), text);
    }
}

#[test]
fn ac_20_ten_levels_are_allowed() {
    assert_eq!(template(&nested_choices(10)).expand(0), "x");

    let wildcards = files(&[("deep", &nested_choices(9))]);
    let template = prepare("__deep__", true, &wildcards).unwrap();
    assert_eq!(template.expand(0), "x");
}

#[test]
fn ac_21_eleven_levels_are_refused() {
    let wildcards = files(&[("deep", &nested_choices(10))]);

    assert_error(&nested_choices(11), &wildcards, "巢狀超過 10 層", 10);
    let message = "wildcard 檔案「deep」第 1 行：巢狀超過 10 層";
    assert_error("a __deep__", &wildcards, message, 2);
}

#[test]
fn ac_21_syntax_errors_have_a_position() {
    let none = files(&[]);

    assert_error("ab{c|d", &none, "左大括號沒有對應的右大括號", 2);
    assert_error("{a|{b}", &none, "左大括號沒有對應的右大括號", 0);
    assert_error("ab}c", &none, "右大括號沒有對應的左大括號", 2);
    assert_error("ab __c", &none, "雙底線沒有成對", 3);
    assert_error("ab __c__", &none, "找不到 wildcard 檔案「c」", 3);
    assert_error("____", &none, "找不到 wildcard 檔案「」", 0);
}

#[test]
fn ac_21_position_counts_utf16_units() {
    let none = files(&[]);

    assert_error("😀貓}", &none, "右大括號沒有對應的左大括號", 3);
    assert_error("😀貓__c__", &none, "找不到 wildcard 檔案「c」", 3);
}

#[test]
fn ac_21_options_that_are_never_picked_are_checked() {
    let message = "找不到 wildcard 檔案「c」";
    assert_error("{a|0::__c__}", &files(&[]), message, 6);
}

#[test]
fn ac_21_error_in_a_wildcard_file_names_the_file_and_line() {
    let wildcards = files(&[
        ("outer", "初雪\n\n__inner__"),
        ("inner", "晨霧\n😀😀😀 {細雨"),
        ("missing", "a\n__nowhere__"),
    ]);

    let message = "wildcard 檔案「inner」第 2 行：左大括號沒有對應的右大括號";
    assert_error("😀 __outer__", &wildcards, message, 3);
    let message = "wildcard 檔案「missing」第 2 行：找不到 wildcard 檔案「nowhere」";
    assert_error("__missing__", &wildcards, message, 0);
}

#[test]
fn ac_21_wildcard_file_without_text_is_refused() {
    let wildcards = files(&[("blank", "\n  \n")]);
    assert_error(
        "a__blank__",
        &wildcards,
        "wildcard 檔案「blank」沒有內容",
        1,
    );
}

#[test]
fn ac_21_wildcard_that_uses_itself_is_refused_quickly() {
    let many_lines = "晨霧 __other__ __other__\n".repeat(1000);
    let wildcards = files(&[
        ("loop", &format!("{many_lines}__loop__ __loop__")),
        ("other", &"初雪\n".repeat(1000)),
    ]);

    let started = Instant::now();
    let error = error("a __loop__", &wildcards);

    assert!(error.message.ends_with("巢狀超過 10 層"), "{error}");
    assert_eq!(error.position, 2);
    assert!(started.elapsed() < Duration::from_secs(5));
}

/// Panics at a second read of any file, because a test without sharing would never end.
struct ReadOnce {
    files: InventedFiles,
    read_names: RefCell<HashSet<String>>,
}

impl WildcardSource for ReadOnce {
    fn read(&self, name: &str) -> Result<String, WildcardError> {
        let is_first = self.read_names.borrow_mut().insert(name.to_string());
        assert!(is_first, "{name} was read again");
        self.files.read(name)
    }
}

/// Level 1 uses level 2 on every line, and so on: 200 lines to the power of 9 without sharing.
#[test]
fn ac_20_wildcards_that_use_each_other_are_read_once() {
    let mut entries = HashMap::from([("level10".to_string(), "x".to_string())]);
    for level in 1..10 {
        let line = format!("__level{}__\n", level + 1);
        entries.insert(format!("level{level}"), line.repeat(200));
    }

    let wildcards = ReadOnce {
        files: InventedFiles(entries),
        read_names: RefCell::default(),
    };

    let template = prepare("__level1__", true, &wildcards).unwrap();

    assert_eq!(template.expand(0), "x");
    assert_eq!(wildcards.read_names.borrow().len(), 10);
}

#[test]
fn ac_21_expansion_that_can_get_too_long_is_refused() {
    let mut entries = HashMap::from([("level10".to_string(), "{|}".to_string())]);
    for level in 1..10 {
        let use_of_next = format!("__level{}__", level + 1);
        entries.insert(format!("level{level}"), use_of_next.repeat(100));
    }

    // Level 10 is one level too deep for its own choice, so the text starts at level 2.
    let error = error("a __level2__", &InventedFiles(entries));

    assert!(
        error.message.ends_with("展開後可能超過 100000 字"),
        "{error}"
    );
    assert_eq!(error.position, 2);
}
