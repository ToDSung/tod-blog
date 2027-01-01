use std::collections::{BTreeSet, HashSet};

use studio_server::lora::{
    AppliedLora, DrawScope, DrawSettings, LoraMenu, LoraMenuItem, MissingLoras, apply_menus,
};

const ON: bool = true;
const OFF: bool = false;

fn menu(count: u32, items: &[(&str, bool, f64)]) -> LoraMenu {
    let items = items.iter().map(|&(lora, enabled, weight)| LoraMenuItem {
        id: format!("item-{lora}"),
        enabled,
        lora: lora.to_string(),
        weight,
    });
    LoraMenu {
        id: "menu".to_string(),
        name: "Sample".to_string(),
        draw: DrawSettings {
            count,
            min_multiplier: 1.0,
            max_multiplier: 1.0,
            scope: DrawScope::Own,
        },
        items: items.collect(),
    }
}

fn with_scope(scope: DrawScope, mut menu: LoraMenu) -> LoraMenu {
    menu.draw.scope = scope;
    menu
}

fn with_limits(min: f64, max: f64, mut menu: LoraMenu) -> LoraMenu {
    menu.draw.min_multiplier = min;
    menu.draw.max_multiplier = max;
    menu
}

fn all_files(menus: &[LoraMenu]) -> BTreeSet<String> {
    let items = menus.iter().flat_map(|menu| &menu.items);
    items.map(|item| item.lora.clone()).collect()
}

fn apply(menus: &[LoraMenu], seed: u64) -> Vec<AppliedLora> {
    apply_menus(menus, seed, &all_files(menus)).unwrap()
}

fn drawn_names(applied: &[AppliedLora]) -> Vec<&str> {
    let drawn = applied.iter().filter(|lora| lora.drawn);
    drawn.map(|lora| lora.lora.as_str()).collect()
}

fn fixed(lora: &str, weight: f64) -> AppliedLora {
    AppliedLora {
        lora: lora.to_string(),
        weight,
        drawn: false,
    }
}

#[test]
fn ac_22_count_0_applies_only_enabled_items() {
    let menus = [
        menu(0, &[("ink", ON, 0.8), ("fog", OFF, 1.0), ("rain", ON, 0.5)]),
        menu(0, &[("ink", ON, 0.3)]),
    ];

    assert_eq!(
        apply(&menus, 1),
        [fixed("ink", 0.8), fixed("rain", 0.5), fixed("ink", 0.3)]
    );
}

#[test]
fn ac_23_draws_2_different_candidates_of_5() {
    let menus = [menu(
        2,
        &[
            ("ink", ON, 0.8),
            ("a", OFF, 1.0),
            ("b", OFF, 1.0),
            ("zero", OFF, 0.0),
            ("c", OFF, 1.0),
            ("d", OFF, 1.0),
            ("e", OFF, 1.0),
        ],
    )];

    let mut seen = HashSet::new();
    for seed in 0..200 {
        let applied = apply(&menus, seed);
        assert_eq!(applied[0], fixed("ink", 0.8));
        let drawn = drawn_names(&applied);
        assert_eq!(drawn.len(), 2);
        assert_ne!(drawn[0], drawn[1]);
        seen.extend(drawn.into_iter().map(String::from));
    }
    assert_eq!(seen, ["a", "b", "c", "d", "e"].map(String::from).into());
}

#[test]
fn ac_24_draws_every_candidate_when_there_are_too_few() {
    let menus = [menu(5, &[("a", OFF, 1.0), ("b", OFF, 1.0)])];

    let applied = apply(&menus, 1);

    let mut drawn = drawn_names(&applied);
    drawn.sort();
    assert_eq!(drawn, ["a", "b"]);
}

#[test]
fn ac_25_draws_a_shared_candidate_once() {
    let shared = [("a", OFF, 1.0), ("b", OFF, 1.0)];
    let menus = [
        menu(1, &shared),
        with_scope(DrawScope::OwnAndPrevious, menu(5, &shared)),
    ];

    for seed in 0..50 {
        let applied = apply(&menus, seed);
        let mut drawn = drawn_names(&applied);
        drawn.sort();
        assert_eq!(drawn, ["a", "b"]);
    }
}

#[test]
fn ac_26_limits_in_reverse_give_the_same_range() {
    let items = [("a", OFF, 0.7)];
    let reversed = [with_limits(2.0, -2.0, menu(1, &items))];
    let ordered = [with_limits(-2.0, 2.0, menu(1, &items))];

    let mut weights = Vec::new();
    for seed in 0..200 {
        let applied = apply(&reversed, seed);
        assert_eq!(applied, apply(&ordered, seed));
        weights.push(applied[0].weight);
    }
    assert!(weights.iter().all(|weight| (-1.4..=1.4).contains(weight)));
    assert!(weights.iter().any(|weight| *weight < -1.0));
    assert!(weights.iter().any(|weight| *weight > 1.0));
}

#[test]
fn ac_27_lists_every_enabled_item_without_a_file() {
    let menus = [
        menu(0, &[("ink", ON, 1.0), ("gone-1", ON, 1.0)]),
        menu(
            1,
            &[
                ("gone-2", ON, 1.0),
                ("gone-1", ON, 1.0),
                ("gone-3", OFF, 1.0),
            ],
        ),
    ];
    let existing = BTreeSet::from(["ink".to_string()]);

    assert_eq!(
        apply_menus(&menus, 1, &existing),
        Err(MissingLoras(vec!["gone-1".into(), "gone-2".into()]))
    );
}

#[test]
fn candidate_without_a_file_is_not_drawn() {
    let menus = [menu(2, &[("gone", OFF, 1.0), ("a", OFF, 1.0)])];
    let existing = BTreeSet::from(["a".to_string()]);

    let applied = apply_menus(&menus, 1, &existing).unwrap();

    assert_eq!(drawn_names(&applied), ["a"]);
}

#[test]
fn scope_decides_whether_earlier_menus_give_candidates() {
    let first = menu(0, &[("a", OFF, 1.0)]);
    let second = menu(5, &[("b", OFF, 1.0)]);
    let third = menu(0, &[("c", OFF, 1.0)]);

    let own = [first.clone(), second.clone(), third.clone()];
    assert_eq!(drawn_names(&apply(&own, 1)), ["b"]);

    let second = with_scope(DrawScope::OwnAndPrevious, second);
    let applied = apply(&[first, second, third], 1);
    let mut drawn = drawn_names(&applied);
    drawn.sort();
    assert_eq!(drawn, ["a", "b"]);
}

#[test]
fn lora_enabled_in_any_menu_is_never_drawn() {
    let menus = [
        menu(5, &[("ink", OFF, 1.0), ("a", OFF, 1.0)]),
        menu(0, &[("ink", ON, 0.4)]),
    ];

    for seed in 0..50 {
        assert_eq!(drawn_names(&apply(&menus, seed)), ["a"]);
    }
}

#[test]
fn drawn_weight_has_4_decimals() {
    let menus = [with_limits(
        0.123_456,
        0.123_456,
        menu(1, &[("a", OFF, 1.0)]),
    )];

    assert_eq!(apply(&menus, 1)[0].weight, 0.1235);
}

/// The expected values come from the first run. A change here breaks the seeds that users saved.
#[test]
fn seed_gives_the_same_draw_after_an_upgrade() {
    let items = ["a", "b", "c", "d", "e"].map(|lora| (lora, OFF, 1.0));
    let menus = [with_limits(0.5, 1.5, menu(3, &items))];

    let applied = apply(&menus, 42);
    let result: Vec<_> = applied
        .iter()
        .map(|lora| (lora.lora.as_str(), lora.weight))
        .collect();

    assert_eq!(result, [("c", 1.3879), ("d", 0.5462), ("a", 0.8445)]);
}
