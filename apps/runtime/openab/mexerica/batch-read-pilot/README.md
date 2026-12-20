# Read batch isolation pilot

This standalone test target is not built by OpenAB or run by its workspace checks, registered as a tool, packaged, or enabled in the product. It uses no external crates. Run `cargo test --offline --locked` from this directory on Linux with `close_range` and seccomp filter support. Unsupported platforms or failed confinement stop before the worker signals readiness.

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

This only demonstrates the isolated worker against fictitious authorization and replies. It does not establish production tool eligibility, request deadlines or handler cancellation, portability beyond systems actually tested, or compatibility of a future UI and server integration. The worker exits when its launching thread dies; a future supervisor would also need its own deadline and cleanup. This target must not be used as a connector or batch tool.
