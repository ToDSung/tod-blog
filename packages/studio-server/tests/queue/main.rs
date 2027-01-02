#[path = "../common/mod.rs"]
mod common;
mod defaults;
mod deletion;
mod edit;
#[path = "../engine/support.rs"]
#[expect(dead_code, reason = "only the engine tests use the rest")]
mod engine_support;
mod engines;
mod fake_clients;
mod history;
mod images;
mod prepared;
mod prompts;
mod races;
mod real;
mod refusals;
mod rounds;
mod stop_race;
mod support;
mod upgrade;
mod warnings;
