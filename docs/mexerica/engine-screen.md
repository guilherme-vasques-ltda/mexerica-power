# Desktop screen trial (disabled)

This is a Mac lab experiment, not general computer control. It uses the existing
`local_cua` host and the bundled Cua Driver 0.73.0. The agent never chooses an app,
PID, window, element token, path, key combination, coordinate, driver tool or
script. No Codex REPL, browser bridge, shell or other workspace action is offered.

## Independent gates

- The server and Desktop Engine controls must both be enabled. A nonproduction
  backend must additionally allow the workspace, Mac and screen trials:
  `MEXERICA_ENGINE_WORKSPACE_TEST`, `MEXERICA_ENGINE_MAC_WORKSPACE_TEST` and
  `MEXERICA_ENGINE_SCREEN_TEST`. The production recipe rejects forwarding these
  test settings. Older clients keep their prior workspace capabilities.
- The Mac test build requires `MEXERICA_WORKSPACE_TEST_BUILD=1` and
  `MEXERICA_SCREEN_TEST_BUILD=1`. In addition to the usual workspace helper pins,
  prepare `build/local-runtime/.cache/mac-workspace/screen.json` containing only
  the lowercase SHA-256 values of `mac-window.node` and `cua-driver`, keyed by
  those filenames. These must be the **final** packaged bytes for the target
  architecture. Build the addon with `sh local-runtime/mexerica/engine/mac-window-build.sh
"$NODE_API_HEADERS" "$OUTPUT"` on a Mac. Keep the driver in the normal runtime
  bundle. Do not add a second driver, probes or a download fallback.
- Only this separate build and a server announcing `mexericaEngineScreen: 1`
  give the owner the TextEdit option. Selection v5 replaces other workspace
  selections. Its identifier is a random handle, not a filesystem path.
  A fresh signed-in request by the owner in a private Bot in Automatic mode is
  required. A Box, a remote/shared computer or a scheduled request cannot enter.

## What can run

Use only a disposable local document with no private data. Leave a single
TextEdit window open. After sending the request, bring the document to the
front. Screen access must already be on; operations beyond viewing also require
app access. Human takeover and the local emergency stop override both.

The host checks the live Apple code identity, process start, frontmost window,
window geometry, focused editable text area, modal state and secure input. A
separate system decision is required for every operation in this trial. Return
to the same window after approval. The host rechecks before dispatch and after
the result. A changed or ambiguous target, cancellation or timeout refuses the
operation. An intervening approval dialog aborts the active driver instead of
letting queued input resume. Cancellation cannot undo an already delivered event.

`view` returns only bounded text from the single editor, not a screenshot or
the window tree. Input uses an element token from a new window snapshot in
the same short-lived driver session. `click` targets the editor, `up` and
`down` scroll one step, and `type` accepts one short literal line. The host
discards arbitrary driver output and refuses detected secrets. The detector is
not proof a document contains no sensitive information.

The pinned driver's `elements_complete` is always false: it projects actionable
rows and does not attest to the absence of other elements. The host requires a
positive native identity check, an untruncated walk and a matching editor token
rather than inferring safety from missing rows. See the driver's
[window contract](https://github.com/trycua/cua/blob/cd0e16f3d16a3c7dfd43bdbb1f549439cd01c67e/libs/cua-driver/rust/crates/platform-macos/src/tools/get_window_state.rs#L763-L780).

## Before any activation

Verify a signed installation, real TextEdit accessibility hierarchy, operation
delivery, a switch during dispatch, secure fields, overlapping windows, app
identity, cancellation, takeover and physical system confirmation. A native
check is a point-in-time observation, not an atomic lock on the window. Tests
using a synthetic window or a loopback provider do not establish those facts.
This trial does not cover Windows, other applications or screen images. Do not
combine screen data with egress, other tools or shared model history.
