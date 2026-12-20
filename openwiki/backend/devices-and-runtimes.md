---
type: subsystem
title: Devices, Boxes and runtime catalog
description: The kinds of runtime a Mexerica conversation can run on — development endpoints, people's own computers reached through a reverse tunnel, and Boxes (cloud machines Mexerica orders) — and how they join, are shared, stay present and are woken.
tags: [backend, runtimes, devices, boxes, tunnel]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-01T18:49:58.420Z
sources:
  - id: openwiki-source-41f70fa63055b8ed317d0176
    resource: repo://apps/backend/src/config/box.ts
  - id: openwiki-source-61690a067af4a3dd2a6337e1
    resource: repo://apps/backend/src/lib/agent/devices/box-instabox-client.ts
  - id: openwiki-source-90d849f1be807eb90cac466f
    resource: repo://apps/backend/src/lib/agent/devices/box-wake.ts
  - id: openwiki-source-87bc0dc90d5f07b0aa3b5163
    resource: repo://apps/backend/src/lib/agent/devices/computer-access-grants.ts
  - id: openwiki-source-273261e04e64cf3280108947
    resource: repo://apps/backend/src/lib/agent/devices/conversation-computer.ts
  - id: openwiki-source-d0b165cf2beeb98891d0d3b8
    resource: repo://apps/backend/src/lib/agent/devices/join-tokens.ts
  - id: openwiki-source-bece2c5fa6bcb5d4b6ab3830
    resource: repo://apps/backend/src/lib/agent/devices/local-runtime/address.ts
  - id: openwiki-source-922cfdce572ed11d35207218
    resource: repo://apps/backend/src/lib/agent/devices/local-runtime/bus.ts
  - id: openwiki-source-ad38b3049b1079c930fc4c7a
    resource: repo://apps/backend/src/lib/agent/devices/local-runtime/holder.ts
  - id: openwiki-source-f931cc328f2205a6f589b045
    resource: repo://apps/backend/src/lib/agent/devices/local-runtime/presence.ts
  - id: openwiki-source-e2ebddd17c878129b583db0d
    resource: repo://apps/backend/src/lib/agent/devices/local-runtime/protocol.ts
  - id: openwiki-source-9f53914c5a15c68e0c7027d7
    resource: repo://apps/backend/src/lib/agent/devices/local-runtime/socket.ts
  - id: openwiki-source-df54af088d01feee47194432
    resource: repo://apps/backend/src/lib/agent/devices/local-runtime/stream-relay.ts
  - id: openwiki-source-0326b641e20c8a92c3feaedc
    resource: repo://apps/backend/src/lib/agent/devices/local-runtime/tunnel.test.ts
  - id: openwiki-source-71928bfbcf8cb7f231f7e161
    resource: repo://apps/backend/src/lib/agent/devices/store.ts
  - id: openwiki-source-1f511c706447f73366cfa5c2
    resource: repo://apps/backend/src/lib/claude-code-preview/box-update.test.ts
  - id: openwiki-source-c86f75e240ac6947e31e92d7
    resource: repo://apps/backend/src/lib/claude-code-preview/box-update.ts
  - id: openwiki-source-faf53114249f79de42b85964
    resource: repo://apps/backend/src/lib/claude-code-preview/runtime-desktop-stream.ts
  - id: openwiki-source-21a6508407c610b974ee4bfd
    resource: repo://apps/backend/src/lib/claude-code-preview/runtime-desktop.test.ts
  - id: openwiki-source-586e71d3920a54c4befa6654
    resource: repo://apps/backend/src/lib/claude-code-preview/session-desktops.test.ts
  - id: openwiki-source-af17c672bdaa2870127a97e3
    resource: repo://apps/backend/src/lib/claude-code-preview/session-desktops.ts
  - id: openwiki-source-d73489c75bd5e527874f682e
    resource: repo://apps/backend/src/lib/identity/agent-runtime.ts
  - id: openwiki-source-ecdeef3f6eef0d731f6aec37
    resource: repo://apps/backend/src/mexerica/box-team-account.ts
  - id: openwiki-source-eea50d04dd18b81565f63a03
    resource: repo://apps/backend/src/mexerica/engine/report.ts
  - id: openwiki-source-9560934e49799fecf12f7f1a
    resource: repo://apps/backend/src/mexerica/machine-memory/admission.ts
  - id: openwiki-source-d962cbb04cbda6f333ff98c9
    resource: repo://apps/backend/src/mexerica/machine-memory/limit.ts
  - id: openwiki-source-640822731d3b647ff3b255ac
    resource: repo://apps/backend/src/mexerica/machine-memory/machine-memory.test.ts
  - id: openwiki-source-73cadf7a07cc5e1d04d2a119
    resource: repo://apps/backend/src/mexerica/vault-readers.mongo.test.ts
  - id: openwiki-source-20f5ca016a4f8df01f94b562
    resource: repo://apps/backend/src/routes/agent/router.ts
  - id: openwiki-source-a73c83ed952e0195951cb634
    resource: repo://apps/desktop/electron/main/local-runtime/cli-auto-update.test.ts
  - id: openwiki-source-599fc2586a16fb3e92623e51
    resource: repo://apps/desktop/electron/main/local-runtime/tunnel-client.test.ts
  - id: openwiki-source-cf79eca242e2e1eb3c33868f
    resource: repo://apps/desktop/src/mexerica/computers/Computers.test.tsx
  - id: openwiki-source-744eec9fa8e971c6337936e0
    resource: repo://apps/desktop/src/mexerica/vault-readers.ts
  - id: openwiki-source-bbbe45e700b30a58c336745b
    resource: repo://apps/desktop/src/views/settings/computerOutdated.test.ts
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Devices, Boxes and runtime catalog

A conversation always runs on one **runtime**: an OpenAB gateway hosting one
agent provider (see [ACP bridge](acp-runtime-bridge.md)). The backend knows
three sources of runtimes:

| Kind                                                              | How it is reached                              | Stored in                          | Code                                         |
| ----------------------------------------------------------------- | ---------------------------------------------- | ---------------------------------- | -------------------------------------------- |
| **Development endpoint**                                          | development configuration                      | runtime catalog                    | `lib/claude-code-preview/runtime-catalog.ts` |
| **Local device** (a person's computer running Desktop or the CLI) | reverse tunnel the device holds to the backend | `agent_devices`                    | `lib/agent/devices/`                         |
| **Box** (cloud machine Mexerica orders)                           | joins as a device, then same tunnel            | `agent_devices` with a `box` field | `lib/agent/devices/box-*.ts`                 |

A team also has a default agent provider for new conversations
(`lib/identity/agent-runtime.ts`), `claude-code` unless changed.

## Devices

An [embedded engine](../desktop/local-runtime.md#embedded-engine) report
identifies a particular installation on the owner's computer. Unlike
ordinary local references, its address requires an engine instance ID.
The server validates reports against the enabled capability and platform.

An `AgentDevice` (`lib/agent/devices/store.ts`) is one computer: owner
`userId`, `deviceId`, label, platform and model, `allowLocalExec` (whether
agents may run commands on it), the agents it currently runs, and optional
`access` grants. A device signed in through a join token stores only the
SHA-256 of its credential and the issue time.

### Joining

There are two ways for a machine to become a device:

1. **Signed in as its owner** — Desktop or the CLI registers the computer with
   the person's own session.
2. **Join token** (`lib/agent/devices/join-tokens.ts`) — one command on any
   machine (`mexerica agent --join`) registers it as the issuer's device without a
   browser. Tokens are prefixed `nbj_`, default to 15 minutes and at most
   24 hours, and are single-use. The machine keeps a device credential (`nbx_`)
   that opens only its own runtime tunnel (plus its owner's vault endpoints) and
   can be revoked alone. A person's computer also stops when they sign out
   everywhere; a Box belongs to its team and has no owner session.

`requireAuthOrDeviceCredential` (`routes/agent/router.ts`) enforces that a device
credential is only accepted on `/agent/devices/<its id>/runtime-tunnel`.

### The reverse tunnel

A local runtime is not reachable from the internet, so the device opens a
WebSocket to `GET /agent/devices/:deviceId/runtime-tunnel`
(`routes/agent/routes-device-runtime.ts`) and holds it.

```mermaid
sequenceDiagram
  participant Dev as Device (Desktop / CLI)
  participant H as Replica holding the tunnel
  participant R as Replica running the turn
  Dev->>H: runtime-tunnel WebSocket (held)
  R->>H: open stream (pub/sub, device holder channel)
  H->>Dev: stream frames over the tunnel
  Dev-->>H: ACP frames from local OpenAB
  H-->>R: frames on the stream's own channel
```

- `local-runtime/holder.ts` holds one device's tunnel on whichever replica it
  reached. Streams opened from **any** replica arrive on the device's holder
  channel, and frames return on the stream's own channel, so the replica running
  the conversation never needs to reach the computer.
- Once both ends are on the same replica, stream data is forwarded locally
  rather than serialized through Redis. The existing pub/sub path still carries
  frames between replicas and establishes the streams.
- Desktop and browser video use binary frames only when the receiver opts in.
  Older clients and hosts still exchange base64; cross-replica pub/sub also
  uses base64. Control and agent transport remain text-only.
- `local-runtime/socket.ts` exposes a stream as a WebSocket-shaped ACP socket,
  which is what `openab-acp-connect.ts` uses for `nuphos-device:` URLs.
- `local-runtime/presence.ts`: presence exists exactly while a tunnel socket is
  open — written on open, deleted on close, and kept alive only by the device
  answering pings.
- `local-runtime/protocol.ts` defines the messages: what the device's agents
  advertise (providers, models, speed options), stream open/close, and frames.

Local runtime ids look like `local_<userId>_<deviceId>[_<provider>[_<instanceId>]]`
(`local-runtime/address.ts`); Claude Code's predate the others and carry no
provider suffix. Each provider a computer runs is its own agent in the team's
runtime list, visible only to its owner unless shared.

A personal CLI host can announce a newer release to its owner as a manual
update. This is a status hint, separate from a downloaded Desktop update: the
server does not install, restart or wake the host. Older hosts and clients
keep the previous behavior.

### Machine memory

Desktop shows how much memory the computer is using in the chat. When usage is
above the configured limit, new sessions on that computer are not started. The
limit and the admission check are enforced by the server, and the desktop host
keeps its own session records.

## Sharing a computer

`computer-access.ts` evaluates the caller's rights and `computer-access-grants.ts`
stores grants. `conversation-computer.ts` checks the conversation separately.
Permission to use a computer does not reveal private conversations. A guest
without use permission can view a shared conversation but cannot run work there.

## Boxes

A Box (`box-instabox.ts`) is a cloud machine Mexerica orders on **instabox** for
a person. It joins as that person's device with a one-time token and then behaves
like any other computer of theirs. Details:

- With `MEXERICA_BOX_TEAM_ACCOUNT_ONLY=true`, the team must connect its own
  account in Settings → Integrations before creating a Box. Without that switch
  (the example default), the deployment account is also an option. See
  `apps/backend/src/mexerica/box-team-account.ts`. Boxes are created with `vault: false` so none of the account's secrets reach it.
- The row stores only which machine it is; state comes from instabox and from
  device presence, so a machine instabox paused on its own is seen, and woken,
  like one Mexerica paused.
- vCPUs count against a team limit (`box-vcpu.ts`, `box-instabox-limit.ts`).
- **Waking** (`box-wake.ts`): a send to an offline Box queues and the Box is
  resumed in the background (at most once a minute); the session queue starts the
  turn once the Box is back. A Box the team's vCPU limit cannot resume is refused
  immediately with `402` instead of queueing forever.
- Updates restart the host on the newest CLI (`box-updating.ts`,
  `box-update-sweep.ts`); free/idle Boxes are swept (`box-free-sweep.ts`).
- Before removing a Box or its team, the server checks that Vault items
  retain a [personal reader](data-model-and-persistence.md#linking-a-computer).
  A blocked deletion does not identify the affected member. The Vault owner
  must verify a personal copy before the person retries and confirms again.
- Deleting a Box deletes the machine and its disks; a failed kill is logged with
  the machine to clean up by hand.

Deletion also checks provider confirmation; see `apps/backend/src/mexerica/instabox-confirm-delete.ts`.

Agents can manage Boxes themselves with the `list_boxes`, `create_box` and
`update_box` tools.

A Box host that advertises individual updates can update one agent CLI
without restarting the other agents. Older hosts retain the update-all flow.
An update of the Mexerica runtime uses the configured signed installer and
restarts the host without updating its agent CLIs.

## Related

- The device side of the tunnel and the local OpenAB bundle:
  [Desktop local runtime](../desktop/local-runtime.md) and [CLI](../clients/cli.md).
- What runs inside a runtime: [Runtime image](../runtime/runtime-image.md).
- Registering a self-hosted runtime: [Self-hosting](../operations/self-hosting-deployment.md).
