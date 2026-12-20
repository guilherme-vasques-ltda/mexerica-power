# Read batch isolation pilot

This standalone test target is not built by OpenAB or run by its workspace checks, packaged, or enabled in the product. It uses no external crates. Run `cargo test --offline --locked` from this directory on Linux with `close_range` and seccomp filter support. Unsupported platforms or failed confinement stop before the worker signals readiness.

The trusted test supervisor starts the worker with an empty environment, its expected parent PID, and private pipes. The worker caps its address space at 64 MB and uses a kernel filter that only allows reading stdin, writing stdout, and exiting. The test supervisor checks kernel status, limits, and open descriptors before sending a request. The worker accepts no script, text expression, provider name, tool name, identity, or credential.

The protocol uses 4-byte frames, with 16-bit quantities in little-endian order:

| Sender     | Frame                   | Meaning                                                                           |
| ---------- | ----------------------- | --------------------------------------------------------------------------------- |
| Worker     | `0, 0, 0, 0`            | Confinement applied                                                               |
| Supervisor | `count, filter, 0, 0`   | Evaluate 1–30 fixed fixture reads and sum quantities for a nonzero category       |
| Worker     | `1, ordinal, 0, 0`      | Request the next authorized read; only the supervisor maps the ordinal to a query |
| Supervisor | `3, category, quantity` | Typed fixture projection; category must be nonzero, quantity at most 1,000        |
| Supervisor | `4, 0, 0, 0`            | Deny; the worker exits without a partial result                                   |
| Worker     | `2, 0, total`           | Final sum; no intermediate result is emitted                                      |

## Backend integration test

The backend test supervisor uses real anonymous pipes (rather than the socket pairs produced by Bun's default `pipe` option on the tested host), and it also checks the kernel's CPU and core-dump limits. It sends only ordinals and counts. The test route admits one exact operator-configured fixture, and checks the conversation, team membership, signed human turn, token revocation, and current native read tool. The only allowed operation counts already-linked conversation resources. An invalid plan, lost authorization, or cancelled read yields no partial result. The ordinary individual tool remains available where normally authorized.

Build with `cargo build --offline --locked --release` here. From `apps/backend`, set `MEXERICA_READ_BATCH_TEST_BINARY` to the absolute path of the built worker and run:

```sh
bun test src/config/mexerica-read-batch.test.ts src/mexerica/read-batch src/routes/agent-sessions-read-batch.test.ts
```

The integration tests use the router, token checks, scope checks, and the native read handler with fictitious storage records. The supervisor currently requires glibc Linux and readable kernel process status, and refuses without them. This is not proof for a live database, the full runtime catalog, the release container, self-host, or any client app. Do not enable the fixture against real accounts or use this target as a connector.
