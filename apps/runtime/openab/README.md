# openab

The ACP gateway the Nuphos runtime image and the Desktop Local runtime run,
built as one binary with `cargo build --release --locked --features unified`.

Vendored from [zeabur/openab](https://github.com/zeabur/openab) at
`9638d34991fb0d0b29dbbd635bd1240c7c670d5d`, a fork of
[openabdev/openab](https://github.com/openabdev/openab). Only the crates that
binary is built from are kept. MIT — see [LICENSE](LICENSE).

## Vendored serenity

`vendor/serenity` is serenity 0.12.5 from crates.io (ISC, see
`vendor/serenity/LICENSE.md`) with one change: its gateway uses
tokio-tungstenite 0.29 instead of 0.21, so the build no longer carries rustls
0.22 and rustls-webpki 0.102 (open RUSTSEC advisories, no fix on those lines).
The edits are limited to the WebSocket glue in `src/gateway/` (`ws.rs`,
`error.rs`, `shard.rs`, `bridge/shard_runner.rs`) and the dependency in
`Cargo.toml`. Drop the `[patch.crates-io]` entry in `Cargo.toml` and this
directory once a serenity release ships tokio-tungstenite 0.29 or newer.
