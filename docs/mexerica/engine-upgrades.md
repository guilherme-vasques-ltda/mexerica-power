# Updating Mexerica Engine

The product pins Pi in a standalone JavaScript module. Desktop uses Electron to run
the module. The Linux agent host still requires Node. External Pi and OpenCode
installations have their own update paths. Never put the embedded directory on PATH
or enable a separate updater for it.

## Choose a candidate

1. Review upstream releases and advisories at least monthly and whenever a relevant
   advisory arrives. Record the reason to change, affected providers, supported
   hosts, the minimum acceptable version and whether returning to the previous
   release is safe. Retire affected capabilities if there is no safe build.
2. Keep two disposable, trusted source checkouts with their locked dependencies.
   Start the first at the approved product revision. Make changes only in the second.
   Use the same Linux machine, Node 24, CPU allocation and dependency manager for
   both. Do not copy a user's home, login, API keys, chat database or build cache.
3. In the candidate checkout edit
   `apps/desktop/electron/main/mexerica/engine/inventory.ts`. Check the published
   release tag, registry metadata and license before downloading any source.
   Keep the Pi packages on one exact stable version. For every changed package,
   compare the downloaded archive against the registry integrity digest and compute
   SHA-256 from the same bytes. Record the exact version and SHA-256. Do not run
   installation hooks from the archives.
4. Review the dependency graph, generated helpers, patches and bundled notices.
   Check the license from the matching tag and the pinned Rolldown credits. Builds
   read both from `apps/desktop/local-runtime/mexerica/engine/licenses`, not from the
   network. When Pi or Rolldown changes version, replace its file there with the
   unmodified one from the new tag, named after the new version, and update its
   SHA-256 in the inventory if the text changed. Follow the project's MIT and
   Apache-2.0 reuse rules. Stop if a new license or a change to a protected file is
   needed. Send proposed NOTICE changes to the maintainer.
5. From the candidate's `apps/desktop`, run
   `node local-runtime/mexerica/engine/fingerprints.mjs`. This build-only command
   fetches the pinned inputs twice into separate temporary folders. It checks the
   input hashes, builds the module and requires identical outputs. It prints sizes
   and digests without staging a module or changing the inventory. Verify the
   outputs independently, then set `sha256` and `noticesSha256`. Never accept a
   mismatch by copying the unexpected digest into the inventory.

## Exercise both versions

Prepare the matching Linux target in each checkout. From `apps/desktop` on x64,
run `node local-runtime/prepare.mjs --targets linux-x64 --desktop-engine --require`.
Use `linux-arm64` on ARM64. For an engine-only comparison, the following command
prepares just the two verified files in a **fresh** checkout. Run it once per tree.
Network access is needed for the build to retrieve its verified inputs.

```sh
node --input-type=module -e '
  import { prepareEngine } from "./local-runtime/mexerica/engine/prepare.mjs"
  await prepareEngine("build/local-runtime/linux-" + process.arch + "/mexerica-engine")
'
```

Run the comparison from a checkout containing this suite. Set `BEFORE` and
`AFTER` to absolute paths to the two trusted `apps/desktop` directories. The runner
imports code from both. Use an isolated, unprivileged Linux environment with only
loopback networking, an empty account and a writable temporary directory. The
sampler needs procfs and `getconf`. Keep other workloads off the machine.

```sh
node local-runtime/mexerica/engine/upgrade.mjs "$BEFORE" "$AFTER" > comparison.json
```

Use the JSON only on exit zero. Keep it with the private validation record.
Compare the two recorded versions, targets, module sizes and hashes against the
reviewed inputs. A failed, skipped or deferred case in the selected contracts stops the comparison.

- The runner checks the candidate tree for engine contracts, card credentials, packaging, update targets
  and external OpenCode session configuration. Each tree runs its real module with
  local API fixtures. The search path contains either no external agent or
  simulated old, newer or unavailable commands. Calling one fails the check.
  These command fixtures do not certify a third-party installation.
- The rehearsal uses the same temporary profile root, identity, in-memory vault
  and mock chat server. It writes a new binding and creates a second profile in
  the candidate. The original host must read both on return. A new agent session
  recovers published replies through the chat tool. No agent database is copied.
  A changed module must be refused before reaching the provider.
- The benchmark alternates the order of the builds over three rounds. Each round
  measures one and five concurrent bots. Cold means the first turn on a fresh
  profile. Warm repeats the same task on that profile in a new conversation.
  Each turn starts a worker. Neither condition flushes the operating system cache.
- `readyMs` ends at the last worker's ready message. `elapsedMs` includes the
  fixed local stream and tool call. Worker CPU sums Linux user and system ticks
  through completion. Peak RSS sums simultaneous worker samples every 10 ms and
  at ready and completion. Shared pages may be counted twice and short peaks may
  be missed. CPU and RSS exclude the host and provider. Both wall clocks start
  immediately before the host begins the turns. Use the medians and inspect
  all raw samples before drawing conclusions.
- The local provider returns fixed usage. Two responses total 30 fixture tokens
  per task. This checks accounting only. Compare request sizes separately.
  Live usage requires an explicitly authorized test with identical model, prompt,
  tools and network conditions. Never infer provider charges from fixture data.

## Decide and release

1. Check the baseline and candidate on the same fixtures, including both API
   shapes, the managed connection, bad keys, streaming, cancellation, resumption,
   usage, profile separation and updater isolation. Investigate every unexplained
   failure, skipped check and performance change before approval.
2. On each supported OS and architecture, follow [Desktop package verification](engine-desktop.md).
   Test the installed executable with no external agent, then with approved local
   versions of external OpenCode 1.x and 2.x and Pi. Record executable paths,
   digests and versions. Verify model, provider and permission overrides are rejected.
   Check the corporate proxy and certificate setup, account changes, manual
   retries, loss of a profile and recovery with a new agent session.
3. For the CLI, follow [Linux agent verification](engine-vps.md). Require a
   signed archive for the exact CLI release and target. Verify on fresh x64 and
   ARM64 hosts, including revocation during a turn, restart and owner changes.
   A missing secure store must make the connection unavailable.
4. Send the evidence and proposed minimum version to the owner. The maintainer
   handles notices, signing, notarization and publication. After approval, roll
   out the whole product to a small group first. Let active turns finish before
   replacing a package. Monitor start failures, refusals and resource consumption
   without capturing messages or credentials.
5. If the candidate fails, pause expansion. Return to the previous verified
   product only when it remains approved and the rehearsal proved compatibility
   with the new writes. Otherwise disable the affected capability and use a
   corrected build with a fresh agent session. Preserve the Mexerica conversation.
   Verify the installed bytes and repeat the installed checks after recovery.
