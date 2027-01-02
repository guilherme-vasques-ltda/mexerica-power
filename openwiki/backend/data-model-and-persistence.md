---
type: subsystem
title: Data model and persistence
description: Where the Mexerica backend keeps state — MongoDB collections and index setup, Redis for cross-replica coordination, S3-compatible object storage, envelope-encrypted secrets with key rotation, and the end-to-end encrypted user vault.
tags: [backend, mongodb, redis, storage, encryption, vault]
verified:
  - by: openwiki/0.9.0
    at: 2027-01-02T05:17:24.908Z
sources:
  - id: openwiki-source-e8a70cb0a32c0632124e2814
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/mexerica/vaultpassword/VaultPasswordLocal.kt
  - id: openwiki-source-ad9a5e8e7ac24e3ffdc375be
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/ui/vault/VaultPage.kt
  - id: openwiki-source-6359e4d1369cdc6cf659dac2
    resource: repo://apps/android/app/src/test/java/ai/nuphos/android/mexerica/vaultrestart/VaultRestartTest.kt
  - id: openwiki-source-5c50c21499d0860103899d70
    resource: repo://apps/backend/src/config/core.ts
  - id: openwiki-source-6023b52aeb2e42ae8aca30d9
    resource: repo://apps/backend/src/config/storage.ts
  - id: openwiki-source-ba12308d700629e537f6e474
    resource: repo://apps/backend/src/lib/agent/run-admission.ts
  - id: openwiki-source-d5c8d2608a2287cb7aa1c26e
    resource: repo://apps/backend/src/lib/agent/thread-queue.ts
  - id: openwiki-source-5edf7f27b2b8b8bdf7233266
    resource: repo://apps/backend/src/lib/byos/secrets/shared.ts
  - id: openwiki-source-cd49cc7b99557275c31ef232
    resource: repo://apps/backend/src/lib/crash-reports.ts
  - id: openwiki-source-1fc4bd76a4498fc72719c86a
    resource: repo://apps/backend/src/lib/db.ts
  - id: openwiki-source-83abe722f9520938a16ffcf3
    resource: repo://apps/backend/src/lib/file-transfer/admission.ts
  - id: openwiki-source-2dc851ccc7e5d7676aaf8cb7
    resource: repo://apps/backend/src/lib/meetings/bot-store.ts
  - id: openwiki-source-8e3d5a2974d0399dd828f233
    resource: repo://apps/backend/src/lib/meetings/byok-store.ts
  - id: openwiki-source-7911ebeef16e0bddc6aced60
    resource: repo://apps/backend/src/lib/meetings/meetings.ts
  - id: openwiki-source-67b245f69d148d7d8fffa498
    resource: repo://apps/backend/src/lib/meetings/reconciler.ts
  - id: openwiki-source-6e303bae3013f71b63e0c25b
    resource: repo://apps/backend/src/lib/meetings/transcript-store.ts
  - id: openwiki-source-368d7f1f25f67608a1e9d13f
    resource: repo://apps/backend/src/lib/redis.ts
  - id: openwiki-source-123e3de394e6dd2f9bd541b0
    resource: repo://apps/backend/src/lib/storage/index.ts
  - id: openwiki-source-855a6116549ccc516e0e238c
    resource: repo://apps/backend/src/lib/vault-lock.ts
  - id: openwiki-source-b8d77af2b3af2b1d06f7245c
    resource: repo://apps/backend/src/lib/vault.ts
  - id: openwiki-source-53dcf06885af6d529d48d495
    resource: repo://apps/backend/src/mexerica/computer-wait/sequence.ts
  - id: openwiki-source-db840d7b617c81380413682c
    resource: repo://apps/backend/src/mexerica/computer-wait/store.ts
  - id: openwiki-source-3e19c4f662d395ef59501396
    resource: repo://apps/backend/src/mexerica/session-recents/routes.ts
  - id: openwiki-source-31f44c55557c8613fbde35be
    resource: repo://apps/backend/src/mexerica/session-recents/store.ts
  - id: openwiki-source-72b36182a5c43de0d5f4a33a
    resource: repo://apps/backend/src/mexerica/team-data/meetings-data.ts
  - id: openwiki-source-5c2642f10c0a5dfe148ee994
    resource: repo://apps/backend/src/mexerica/team-data/vault-entries-data.ts
  - id: openwiki-source-11f42f7e0526f24917c4fd03
    resource: repo://apps/backend/src/mexerica/transcript-human-guard.ts
  - id: openwiki-source-18d80687d8039a672ed72f3f
    resource: repo://apps/backend/src/mexerica/vault-approval/approval.ts
  - id: openwiki-source-74fe65866d9036bcf5fec789
    resource: repo://apps/backend/src/mexerica/vault-approval/computer-link.ts
  - id: openwiki-source-e82c9673f2e8389788df14cc
    resource: repo://apps/backend/src/mexerica/vault-entries/files.ts
  - id: openwiki-source-9ab5039400e1f4b8b0c22906
    resource: repo://apps/backend/src/mexerica/vault-entries/legacy-link.ts
  - id: openwiki-source-69a6e30980a90a1f4a31bfbd
    resource: repo://apps/backend/src/mexerica/vault-entries/routes.ts
  - id: openwiki-source-d42ff175d0ecc83c5b77c0b9
    resource: repo://apps/backend/src/mexerica/vault-kept.ts
  - id: openwiki-source-82459d2544477bdca04ff988
    resource: repo://apps/backend/src/mexerica/vault-password/holder.ts
  - id: openwiki-source-75e5cb60b769dd195c4e0248
    resource: repo://apps/backend/src/mexerica/vault-password/password.ts
  - id: openwiki-source-0d9fc229b6253bb36a544b02
    resource: repo://apps/backend/src/mexerica/vault-password/routes.ts
  - id: openwiki-source-cc89c150478e8fc24016d256
    resource: repo://apps/backend/src/mexerica/vault-readers.ts
  - id: openwiki-source-6529d5f50fb9dba54d65b127
    resource: repo://apps/backend/src/mexerica/vault-restart/challenge.ts
  - id: openwiki-source-9ed017661698329b1dab8833
    resource: repo://apps/backend/src/mexerica/vault-restart/client-contract.json
  - id: openwiki-source-31707471c43ab84072495583
    resource: repo://apps/backend/src/mexerica/vault-restart/generation.ts
  - id: openwiki-source-2fd44a7e8be1c645dfa3cad9
    resource: repo://apps/backend/src/mexerica/vault-restart/identity.ts
  - id: openwiki-source-22f6dd3d71e3f8fd5c6a08f6
    resource: repo://apps/backend/src/mexerica/vault-restart/restart.ts
  - id: openwiki-source-1c83b8be0cca6c2bcdbfd32f
    resource: repo://apps/backend/src/mexerica/vault-secret-card.ts
  - id: openwiki-source-84269ae7dfd4c5499af0722a
    resource: repo://apps/backend/src/models/common.ts
  - id: openwiki-source-e58454feb12a7ad06482ae9b
    resource: repo://apps/backend/src/models/indexes.ts
  - id: openwiki-source-160a462999028916587f64b0
    resource: repo://apps/cli/src/mexerica/vault_approval.rs
  - id: openwiki-source-6d5974d44cd327aedddc49a9
    resource: repo://apps/cli/src/mexerica/vault_restart.rs
  - id: openwiki-source-8e6c9cd73d23d17143533c2c
    resource: repo://apps/desktop/electron/mexerica/vault-approval.ts
  - id: openwiki-source-e95bcfa39dc9a155502cc6ef
    resource: repo://apps/desktop/electron/mexerica/vault-entries/client.ts
  - id: openwiki-source-20bcaab28a379e67796f0970
    resource: repo://apps/desktop/electron/mexerica/vault-password/service.ts
  - id: openwiki-source-a31046ae94231a18c59e31c6
    resource: repo://apps/desktop/electron/mexerica/vault-trust.ts
  - id: openwiki-source-46b2b6bbe205293ec80ff6a0
    resource: repo://apps/desktop/electron/vault/vault.ts
  - id: openwiki-source-d2cc3ce7be0b4f5f217f87ec
    resource: repo://apps/desktop/src/components/agent/panel/replyTarget.ts
  - id: openwiki-source-9b81984651af12266e4c6109
    resource: repo://apps/desktop/src/mexerica/vault-card/vaultSecretModel.ts
  - id: openwiki-source-60009d5ae27ad444cdb3baa7
    resource: repo://apps/desktop/src/mexerica/vault-entries/VaultEntries.tsx
  - id: openwiki-source-4f3ce815433bfe825125d570
    resource: repo://apps/desktop/src/views/settings/VaultSection.tsx
  - id: openwiki-source-6bf43f91a77fedd01b9b6b10
    resource: repo://apps/desktop/src/views/settings/VaultSharePicker.tsx
  - id: openwiki-source-e619f086763924f949fd5b31
    resource: repo://apps/ios/nuphos-ios/Mexerica/VaultPassword/VaultPasswordViews.swift
  - id: openwiki-source-9c45bdd384662d8d5cd5f91f
    resource: repo://apps/ios/nuphos-ios/Mexerica/VaultRestart/VaultRestartFlow.swift
  - id: openwiki-source-f4e6f54f94e6f485388da32b
    resource: repo://apps/ios/nuphos-ios/Views/Vault/VaultView.swift
  - id: openwiki-source-13e1d882974245df06cd14cd
    resource: repo://apps/runtime/image/mexerica/vault-mask.mjs
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Data model and persistence

The backend stores durable state in **MongoDB**, coordinates replicas through
**Redis**, keeps files in **S3-compatible storage**, and encrypts secrets at the
application layer before they reach the database.

## MongoDB

`apps/backend/src/lib/db.ts` owns the single `MongoClient`. `connectDb()` is
called at startup and `db()` throws if used before it. Command monitoring is
only turned on when OpenTelemetry is enabled, so deployments that do not opt in
do not pay for per-command events. `withTransaction(body)` runs a group of
writes atomically.

Configuration: `MONGODB_URI` is required and `MONGODB_DB` defaults to `atlas`
(`config/core.ts`) — the historical internal name of the product, still used for
the database and Redis key prefixes.

### Where documents are defined

There is no ORM. Each module declares a TypeScript document type and a
`collection()` accessor next to the code that uses it:

- `src/models/` re-exported by `src/models.ts`: teams and members (`team.ts`),
  cloud/devtool/integration **bindings** (`bindings-cloud.ts`,
  `bindings-devtools.ts`, `bindings-integrations.ts`), dashboards, database
  connections, designs, diagrams, boards, OAuth clients and tokens, instructions
  and personal credentials.
- `src/lib/agent/db/`: conversations, messages, events, channels, archive,
  participants, read state and settings history (see
  [Conversations and turns](conversations-and-turns.md)).
- `src/lib/identity/`: users, sessions, CLI tokens, MFA, device logins (see
  [Authentication](auth-and-identity.md)).
- Feature folders own their own collections (triggers, memory, runtime registry,
  vault, …).

Common binding fields are in `models/common.ts`: a `BindingAccess` allow-list
with the connecting member as owner, a share choice (`private`, `team` or
`members`), and the `EncryptedEnvelope` type.

### Indexes

`setupIndexes()` (`models/indexes.ts`) creates indexes at startup in named
groups (core, identity, vault, cli-tokens, user-sessions, agent, triggers, …),
each group delegating to a `setup*Indexes` function exported by its owning
module. `tolerateIndexConflict` turns Mongo errors 85/86 (an index with the same
name but a different spec, typically created by another branch's backend on a
shared replica set) into a warning, so one conflicting group does not crash-loop
startup. TTL indexes expire short-lived documents such as sign-in sessions.

## Redis

`lib/redis.ts` connects through **Redis Sentinel** (`ATLAS_REDIS_SENTINELS`
lists `host:port` entries, default port 26379, with an optional NAT map). Redis
is optional: `redisEnabled()` follows config, and `withRedis(op)` returns `null`
when Redis is disabled or an operation fails or times out, so callers degrade
explicitly. Each replica has a stable `replicaId` (the pod `HOSTNAME`, or a
random per-process id locally) used for pub/sub routing. A socket silent for 5 s
after a command is treated as half-open and reconnected.

What Redis is used for:

- per-session run reservations and the active-run index, so two replicas never
  run the same conversation (`lib/agent/run-admission.ts`, `run-store/`);
- the pending message queue for busy conversations
  (`lib/agent/pending-messages.ts`);
- routing decision waits to the runtime that holds them;
- rate-limit quotas (for example device login) and resumable stream replay.

The local development stack runs a single replica without Redis. Outside
development, moving an Agent to another runtime or deleting it without Redis
answers 503 (`lib/agent/run-admission.ts`). The Bot dispatch queue needs Redis
everywhere and refuses to enqueue without it (`lib/agent/thread-queue.ts`).

## Recent conversations

`mexerica_session_recents` keeps up to eight distinct conversations per user and
team, newest first. Each visit contains a session ID and opening time, not a
copy of the chat. The server checks membership and prunes conversations the user
can no longer read. Concurrent writes retry against the latest revision so
pruning does not erase a simultaneous visit. See
[Desktop search](../desktop/agent-chat-ui.md#recent-conversations-in-search) for
import and offline behavior.

## Computer waits

MongoDB stores the sender's consent, full message, deadline and outcome
separately from the session queue. A shared sequence orders ordinary and held
sends across replicas. The
[queue](conversations-and-turns.md#waiting-for-an-offline-computer) can
therefore recover a missing entry without letting newer messages pass it.

## Meeting Bot records

Workspace Recall.ai connections are stored separately in
`mexerica_meeting_byok_accounts`. The backend encrypts the credential at rest
and returns only a masked identifier to administrators. The meeting Bot record
identifies which account owns the call.

`mexerica_meeting_bots` tracks a join independently of the conversation created
for it. The reconciler uses these records to finish calls missing an end event
and retry outstanding
[usage records](acp-runtime-bridge.md#meeting-participation). The team-data
registry includes meeting Bot records.

The inviter's personal Drive receives a chronological Markdown document under
`/transcriptions`. The stored document ID prevents duplicate copies for the same
meeting Bot. Suggested commitments are pending human confirmation, not approved
actions. Bot suggestions are excluded. The transcript store participates in
account and team erasure.

## Desktop crash metadata

For new uploads the backend validates the minidump signature and records only
its size, receipt time, report ID and recognized diagnostic annotations. There
is no retained dump or duplicate native-crash analytics event. MongoDB expires
metadata after seven days, with asynchronous physical deletion. Previously
written objects and events are not moved or cleaned up by this policy.

## Object storage

`getStorageProvider()` (`lib/storage/index.ts`) returns the S3 provider
configured by `MEXERICA_FILE_TRANSFER_*` (`config/storage.ts`): bucket, region,
keys and an optional endpoint for any S3-compatible service (RustFS/MinIO in the
dev and Compose stacks, R2, …). The function already takes a `teamId` so a
per-team bring-your-own bucket can be added without changing callers. It is used
for file transfer, attachments and generated artifacts, typically through
presigned URLs.

### File transfer volume

The server reserves up to 5 GiB per team per fixed UTC hour. The number of
transfers is not capped separately. Concurrent reservations share the same
counter. Failed deliveries return their reserved bytes once. On exhaustion the
response gives the next reset time; wait until then instead of retrying.

## Secrets at rest

Connected-account credentials, runtime keys and installation tokens are stored
as `EncryptedEnvelope`s: AES-256-GCM with a `keyId`, IV, auth tag and
ciphertext. `createSealer` (`lib/byos/secrets/shared.ts`) builds a sealer for
one key from a list of env vars in fallback order. Rotation needs no downtime:
set the new key in `NAME` and the old one in `NAME_PREVIOUS`, deploy, run
`scripts/rewrap-byok-secrets.ts` to re-seal envelopes, then drop the previous
key. GCM authentication means a wrong key fails instead of returning garbage.

## The Mexerica Vault

A Vault can be opened with its vault password. Changing that password requires a
session tied to an enrolled device, checked on the server. On a new device,
Desktop can open the Vault with the vault password. A device trusts only its own
key, and signing out forgets the Vault key. The CLI, iOS and Android apps can
also open the Vault with the vault password. An Android device forgets its kept
Vault key on restart.

`lib/vault.ts` stores a user's personal secrets **encrypted on their own
devices**. The backend keeps device public keys (X25519), item ciphertext and
per-device wrapped item keys (HPKE) in `vault_devices` and `vault_items` — never
a private key or plaintext — and always keeps every item readable by at least
one device so it can be shared again or rotated. Limits are 50 devices and 1000
items per user, and writes are serialised per user with a 30-second lock in
`vault_locks`. Desktop holds one key for every vault; a CLI computer can create
one per person (`mexerica vault keygen --user`). See [CLI](../clients/cli.md).

### Device confirmation

Desktop, Android, iOS and the CLI first attempt normal approval or removal. Only
a `vault_approver_required` response and an advertised `vaultApproval: 2`
trigger a proof from the enrolled device. The proof binds the response to the
challenge ID rather than a session identifier unknown to the client. The client
retries the operation once. Other errors do not trigger proof.

With
[Vault approval v2](../operations/self-hosting-deployment.md#feature-settings)
enabled, approval requires another enrolled personal device. A Box or other
non-Desktop computer can receive shared items but cannot approve devices.
Removal requires an eligible personal device or the target's own session. The
last enrolled device and the last eligible approver cannot be removed, even when
another computer is enrolled. Accounts predating the enrollment records require
fresh verification even for a first device. A previously used Vault cannot
silently start over. A session is linked when it adds a device or proves
possession of its key. Removing a device ends its linked session in the same
transaction unless that session requested removal. Other sessions stay intact.
If no session is linked, sign the device out separately.

Removing a Vault device is one database transaction. The backend checks that
another enrolled personal device can still open each affected legacy item and
typed entry. It removes the device and drops its wrapped keys together. If any
step fails, none of these changes are committed.

Desktop, Android, iOS and the CLI distinguish enrollment from local trust.
Before sharing new keys with another enrolled device, compare its fingerprint
and confirm it on the sending device. Approving a device here also confirms it
here. Trust binds the device ID and the compared key. Reusing the same key under
a different ID requires another comparison. Removing a device clears its local
confirmations. Other clients forget it when a complete, valid list for the same
account no longer includes it. An offline device still listed is not removed.
Failed or partial reads do not clear trust. Desktop does not add a recipient
just because the server lists it during rotation.

### Starting the Vault again

Desktop, Android, iOS and the CLI use the same versioned restart contract. The
user acknowledges the loss of access and verifies identity using a method
offered by the server. An explicit refusal keeps the old local key. If the final
response is lost, the client keeps the pending key separate and checks for an
enrolled device with that exact public key before promoting it. A missing
response alone is not proof of success.

If every enrolled device is lost, a server advertising `vaultRestart: 1` can
start an empty Vault after fresh identity verification. This is not recovery of
the old contents. Prior items, entries and files remain sealed in a retired
generation and are not available to the new device.

Before issuing a challenge and again before committing the restart, the server
checks whether any legacy item or typed entry can only be opened on a Box. If
so, it refuses the restart without spending the receipt. Save and verify a copy
on a personal device before retrying.

The server consumes a single-use receipt, retires the old devices and enrolls
the new one in a single transaction. A failure rolls back all three changes. A
second restart within 24 hours is refused. Sessions linked to retired devices
end; other sessions except the verified one also end by default.

### Linking a computer

Every new share must keep at least one enrolled personal device as a reader. A
linked personal Desktop qualifies; a remote computer, Box, pending device or
stale selection does not. The server checks both legacy and typed items. Desktop
also checks the selection locally, including against older servers.

Desktop can link a personal Vault device to the computer it runs on. With
approval v2 enabled, that computer must be registered as the person's own, not
enrolled with a join token. With either setting, a Box cannot use a personal
device key and linking never replaces an existing computer reader. If the CLI
already enrolled this computer, first share any items only its key can open with
another device and verify access before removing that CLI entry and linking
Desktop.

### Typed entries

The synchronized login schema excludes
[device-local one-time code setup](../desktop/electron-architecture.md#device-local-one-time-codes).
The backend rejects entry writes containing setup material. Existing version 2
readers continue to receive the ordinary login format.

Typed entries are separate from legacy named items. The server advertises
version 2 through `GET /mexerica-vault/capabilities` only when enabled. Treat a
missing capability or an older server's 404 as unavailable. A signed-in person
or personal token can use `/mexerica-vault/entries`; Bots and tasks cannot. On
supported servers,
[Desktop](../desktop/electron-architecture.md#typed-vault-entries),
[Android](../clients/android.md#typed-vault-entries) and
[iOS](../clients/ios.md#typed-vault-entries) expose these entries alongside
legacy items.

The client seals the summary (including title and type) separately from the body
and checks the returned entry ID. The server stores ciphertext under a lowercase
UUID and revision. Edits and deletes must match the revision read. Legacy items
and entries share the Vault lock and count limit, but legacy routes cannot
overwrite entries. Account deletion covers both stores.

Removing a device drops its wrapped keys and marks the entries it held for
rotation. Removal is refused if an entry would lose its last device. Desktop's
`rotateLeft()` re-encrypts marked entries it can open with fresh keys for the
remaining locally confirmed recipients. It leaves inaccessible entries for
another device and uses revision checks to avoid overwriting a concurrent
rotation.

### Vault document files

With `vaultEntries.documents` enabled, the client uploads encrypted bytes before
saving the entry. MongoDB tracks the file; the bytes live in dedicated
[durable storage](../operations/self-hosting-deployment.md#mexerica-deployment-settings).
The Vault lock serializes quota checks. An entry can attach only its own owner's
uploads for that entry. A failed save leaves the previous entry intact. The
cleanup sweep removes unclaimed uploads after a day and files no longer
referenced by an entry. Account erasure includes the owner's files.

## Secret cards and masking

A credential card requesting a single secret can direct Desktop, iOS or Android
to save it to the Vault instead of posting it to chat. Saving does not grant a
Bot access. In **Settings → Vault**, check that the item is shared with the
computer the Bot uses. Desktop shows the destination in both chat and Inbox.
Legacy file cards and website forms describe their runtime files rather than
promising Vault storage.

Local command output and the runtime adapter mask known Vault values; this is
not a guarantee for transformed data. The private project notes keyring is
reserved: generic deletion and computer reads are refused.

## Related

- Startup order (connect, indexes, background jobs):
  [Backend bootstrap](server-bootstrap-and-config.md).
- How encrypted credentials are resolved for a turn:
  [Connected accounts, connectors and credentials](integrations-and-credentials.md).
