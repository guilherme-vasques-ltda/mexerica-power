# Desktop resource trial

This is a separate, disabled experiment for the embedded Engine on Linux x64 and
macOS. It does not change a Bot's default engine. It is not a general shell,
plugin installer or MCP client for arbitrary URLs.

## Negotiation

The server requires a `test` or `development` environment and all three
`MEXERICA_ENGINE_WORKSPACE_TEST`, `MEXERICA_ENGINE_TERMINAL_TEST` and
`MEXERICA_ENGINE_RESOURCES_TEST` switches. macOS also requires
`MEXERICA_ENGINE_MAC_WORKSPACE_TEST`. The test build requires the workspace,
terminal and resources build switches (`MEXERICA_WORKSPACE_TEST_BUILD=1`,
`MEXERICA_TERMINAL_TEST_BUILD=1`, `MEXERICA_RESOURCES_TEST_BUILD=1`) and the
corresponding verified workers. The Mac build requires its pinned native helpers.

The server keeps `mexericaEngineWorkspace` at 3 for earlier clients. Only a
resource build with `mexericaEngineResources: 1` can present a separate fourth
selection. An older server cannot grant it. The owner selects **MCP servers ·
Skills** and a local lab folder in a private Bot conversation. This replaces
the previous workspace selection, not an additive grant. It never grants
general reads, edits, shell commands, posts, credential vending or delegation.
An earlier option does not gain resource access.

Only a fresh, direct, signed-in owner turn in Automatic mode on the owner's
Desktop qualifies. Neither a VPS, Box, shared runtime, scheduled event nor a
reply by another user qualifies. The server stores the opaque folder handle,
runtime, selection revision and connector digest. The actual path remains on
the Desktop. A change to a connector definition requires choosing again.
Disconnect before ending the experiment; then disable all test switches.

## Scope

- The backend uses the Bot's selected team servers and live credential access.
  It accepts up to four public HTTPS endpoints and 32 tools, JSON replies and
  the supported MCP protocol version. Restricted profiles, unrecognized
  credentials and local stdio servers are not offered. No URL, configuration
  or decrypted header is sent as a tool declaration. The product's pinned
  transport checks DNS and does not follow redirects.
- Pi receives four fixed operations. A lookup returns third-party descriptions
  and schemas as data, not as system instructions. Because even the catalog
  contains external data, every outbound function invocation requires a fresh
  decision for that function, version and exact arguments. No server-supplied
  safety hint grants permission. On Mac these exceptions require system approval.
  Revocation aborts outstanding requests and rejects late answers. It cannot
  undo work the remote server has already performed.
- The product skill store supplies active human-authored personal and team
  packages, with the personal version taking precedence. The catalog binds
  authorship, revision and file digests. Skill text is returned separately from
  system policy. The lab accepts only a single local `git diff` operation from
  a selected shell script, with an optional Bash shebang, `--cached` and one
  literal path. The card shows the script digest and command. The worker checks
  an immutable copy and asks the existing restricted terminal to run the plan.
  No interpreter receives a path supplied by the model. Raw output stays local.
- The server assembles versioned policy and the owner's authorized team,
  personal, Bot and project instructions. The Pi resource loader stays off.
  The project cannot add system rules, extensions or MCP servers. Resource turns
  do not stream generated text into chat or share model history with other turns.

Use synthetic data only. The test suite covers the adapters, signed request
boundary, revocation, changed definitions, changed scripts, native dialogs and
the Pi worker with a loopback provider. Running a fixture is not evidence of a
signed Mac installation or permission to deploy.
