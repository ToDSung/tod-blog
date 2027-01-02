//! The HTTP API in front of a real queue, with fake engines and clients.

#[path = "../common/mod.rs"]
mod common;
mod documented;
#[path = "../engine/support.rs"]
#[expect(dead_code, reason = "only the engine tests use the rest")]
mod engine_support;
mod errors;
mod events;
#[path = "../queue/fake_clients.rs"]
#[expect(dead_code, reason = "only the queue tests use the rest")]
mod fake_clients;
mod http;
#[path = "../queue/prepared.rs"]
mod prepared;
mod refusals;
mod routes;
#[path = "../queue/support.rs"]
#[expect(dead_code, reason = "only the queue tests use the rest")]
mod support;
mod ui;
