# @mexerica/plugin-sdk

The manifest schema (v1), validator and test kit for the Mexerica plugin platform. Pure TypeScript
and Zod: no Bun, Electron or database dependency, so the same package runs in the server, in the
apps' decoders and in a plugin's own tests.

**Status.** The platform is behind a flag that is off by default (see [Flag and states](#flag-and-states)).
Everything below describes v1 as implemented; v1 is **not frozen**. It freezes only after the
acceptance of the whole platform, and until then a field can still change. No real remote connection
exists yet: remote plugins are reviewed and exercised only in simulation.

## Contents

- `src/`: manifest schema, `ctx` types and the test kit (`@mexerica/plugin-sdk/testing`).
- `examples/notes-digest/`: a complete fictional plugin with one read tool and one write tool.
- `template/`: the starting point this guide tells you to copy.
- `guide/`: a test that follows this guide from the template in a temporary directory.

## Create a plugin from scratch

1. Copy `template/` to a new folder, for example `my-plugin/`.
2. In the copy's `package.json`, point `@mexerica/plugin-sdk` at this package:
   `"file:<path to packages/plugin-sdk>"` (the template ships `file:../..`, which is right only when
   the copy sits two levels below this package).
3. Run `bun install`.
4. Edit `src/manifest.ts`: pick a lowercase dotted `id` (`<namespace>.<name>`; the namespaces
   `mexerica`, `nuphos`, `core`, `system`, `plugin`, `plugins`, `mexerica-plugins` and `v1` are
   reserved for built-in plugins), then declare permissions and tools.
5. Edit `src/handlers.ts`: one handler per declared tool, keyed by its qualified name. A handler
   reaches the host only through `ctx` and never imports a database, the environment or a session.
6. Run `bun run typecheck` and `bun test`.

### Check the manifest

`definePlugin(input)` validates and freezes a manifest, and throws one error listing every problem.
`validateManifest(input)` returns `{ ok: true, manifest }` or `{ ok: false, issues }` without
throwing, which is what to use on documents you do not control.

What v1 requires:

| Field                           | Rule                                                                                                                                                          |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schemaVersion`, `apiVersion`   | Both `1`.                                                                                                                                                     |
| `id`, `version`                 | Dotted lowercase id; plain `major.minor.patch`.                                                                                                               |
| `origin`                        | `builtin`, `installed` or `remote`. The host attests the origin; a manifest cannot claim a better one.                                                        |
| `entry.backend`, `entry.client` | Ids registered in the build, never a path or file name.                                                                                                       |
| `permissions[]`                 | `operation` (`read`, `create`, `edit`, `delete`, `send`), `resource`, `scopes` and a purpose. The resource of a tool permission is the tool's qualified name. |
| `tools[]`                       | Qualified name `<plugin id>.<tool>`, a bounded input schema and an `effect`. An effect left out is `unknown`.                                                 |
| `secrets[]`, `settings[]`       | Names and shapes only, never values. Setting keys are lowercase (`digest-size`).                                                                              |
| `http.hosts[]`                  | Exact lowercase domain names: no wildcard, no IP address, no `localhost`. Declaring a host does not by itself allow access.                                   |

Documents are limited in size and depth. Read the schema in `src/manifest.ts` for the exact limits.

## Test with the kit

`@mexerica/plugin-sdk/testing` has everything a unit test needs and nothing that touches a network
or a database:

- `createTestContext(manifest, { settings?, grants? })` returns `{ ctx, logs, stored(), cancel() }`:
  an in-memory `ctx` with working storage and settings, `grants.check` answering only for the
  `"<operation>:<resource>"` pairs you list, and the same refusals the host gives for everything a
  plugin must not do (secrets, network, events, jobs and notifications are refused).
- `validManifest(overrides)` and `manifestFixture(overrides)` build a valid manifest to vary in a test.
- `createFakeClock()` is a clock that moves only when told.

```ts
const { ctx, stored } = createTestContext(manifest, { settings: { 'digest-size': 1 } })
const handlers = createHandlers(ctx)

await handlers['acme.notes-digest.add']!({ title: 'Plan the offsite' })
expect(Object.keys(stored().notes!)).toHaveLength(1)
```

Run the SDK's own tests, which include the example and this guide's walkthrough, with
`bun test` in this folder.

## Interrupted scheduled jobs

The platform records each scheduled attempt before calling the handler. If a write loses its reply
or times out, the host keeps that attempt pending for verification, including after a restart.
Read-only jobs and writes that the handler verifies it never dispatched can retry under their usual
backoff.

A verified decision identifies one attempt in one instance. If the write already happened, the
next run uses the normal schedule. A verified absence can permit another attempt while the same
generation is still active. Reactivating the instance never retries an older uncertain write.

## The example

`examples/notes-digest/` is written from scratch around a fictional notes plugin, with no network,
no secret and no third-party product:

- `manifest.ts`: a v1 manifest with a read tool (`digest`, no approval) and a write tool (`add`,
  `effect: 'create'`, always asks the person first), and the matching permissions.
- `handlers.ts`: both handlers use `ctx.storage` (values), `ctx.settings` and `ctx.logger`.
  Everything stored through `ctx` is namespaced by the host to one team, plugin and instance.
- `notes-digest.test.ts`: the manifest and the handlers through the test kit.

On the server the platform wires the same handlers to a real instance: it installs the plugin,
asks the team to approve the declared permissions, activates it, and exposes each tool to a Bot
only when that Bot was explicitly granted. A read runs; the write tool asks for a single-use
approval bound to the exact arguments. Switching the plugin off removes its handlers, timers and
listeners at once; the team's stored values stay until someone deletes them on purpose, and
neither activity rows nor jobs hold a lease afterwards. The backend test
`apps/backend/src/mexerica/plugins/platform/notes-digest.mongo.test.ts` runs this whole path.

## What the platform refuses

- **An unknown effect.** A tool whose effect is `unknown` is treated as the strictest kind and asks
  every time; a remote plugin's manifest is refused outright if a tool has no declared effect.
- **A destination that was not approved.** A remote plugin names its destinations; every tool binds
  to exactly one, and `http.hosts` must match them exactly. Wildcards, IP literals, private or
  internal names, query strings and dot segments are refused, and a changed host, path or payload
  field is a new review.
- **Local access.** A remote manifest that mentions the file system, a shell or process, a script,
  an interface to run locally, or the environment is refused. Remote plugins ship no entry, no slots,
  no routes, no jobs, no events and no credential of their own yet.
- **A false built-in.** A reserved namespace is for `origin: 'builtin'` only, and a remote plugin
  cannot present itself as official.
- **Approval on a write.** A remote tool that is not a read always asks, whatever `approval` says.
- **Anything undeclared.** `ctx.secrets` only sees declared names, a missing key blocks activation,
  `ctx.http.fetch` is denied in this release, and a plugin sees only a closed list of reasons
  (`PluginDenied`), never a detail.

## Compatibility matrix (v1)

### Server and app

The server announces the platform at `GET /mexerica-plugins/v1/:teamId/capabilities`, which
returns `{ "platform": { "version": 1, "apiVersion": 1 } }`. An app asks before it shows anything
and falls back to the previous behavior when the answer is missing.

| Server | App | Result                                                                                         |
| ------ | --- | ---------------------------------------------------------------------------------------------- |
| N      | N   | The catalog shows, read-only, when a flag is on.                                               |
| N      | N−1 | The older app never asks, so its Plugins or Connectors page is unchanged and keeps working.    |
| N−1    | N   | No such route (or the flag is off), so the app treats the catalog as unavailable and hides it. |
| N−1    | N−1 | Unchanged.                                                                                     |

An app that cannot read a field it does not know ignores the item; an old app never edits what only
the new server understands.

### Surfaces

| Surface           | What it shows today                                                     |
| ----------------- | ----------------------------------------------------------------------- |
| Desktop           | A read-only group on the Plugins page, only behind the capability.      |
| Android           | A read-only section on the Connectors page, only behind the capability. |
| iOS               | A read-only section on the Connectors page, only behind the capability. |
| CLI               | No surface.                                                             |
| Browser extension | No surface.                                                             |

No client switches a plugin on or off yet, and none gets more power than the signed-in person has.

### Flag and states

Two server flags:

- `MEXERICA_PLUGIN_CATALOG`, **on by default**, shows the read-only catalog and nothing else. The existing integrations
  (delegation, WhatsApp, Gmail) behave exactly as before, and no plugin tool or job runs.
- `MEXERICA_PLUGIN_PLATFORM`, **off by default**, turns on the platform itself: plugin tools, jobs and the restrictions on
  existing integrations. It also shows the catalog.

While both are off, the catalog routes answer "not found", so no app shows anything.

Switching an instance off aborts what is still running in this process: the signal given to the
plugin fires, the caller gets a refusal and a late result is dropped, even when the instance is
switched on again in the meantime. If something could not be cleared, the instance stays
`deactivating` until it is switched off again or reconciled.

Catalog entries are `available`, `unavailable` or `error`; an item that fails to load marks only
itself. The lifecycle of an instance on the server is `available`, `installed`,
`awaiting_approval`, `activating`, `active`, `deactivating`, `revoked`, `error` and `incompatible`.
Switching off keeps data and grants; revoking drops the approval, and activating again needs a new
consent.

### Not available yet

- A real connection to a remote service. Remote plugins are reviewed and exercised with an injected
  fake transport only.
- Management of plugins from the apps (read-only catalog).
- A frozen v1: the schema can change until the platform is accepted as a whole.

### Out of scope for v1

Writes from the apps (install, switch on or off, grant) and a real remote transport are not part of
v1. Each one ships only as its own change, with its design, review and tests.

What the platform already enforces for secrets and network: a stored secret can only be attached
to `Authorization` or `X-API-Key`, and every outbound request must go to an `https` host listed in
`http.hosts`; the default transport still denies everything.
