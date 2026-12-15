---
type: "Reference"
title: "One-shot guidance simulation"
verified:
  - by: openwiki/0.9.0
    at: 2026-12-15T19:24:20.968Z
sources:
  - id: openwiki-source-076a2a79a1c6221e04c1b160
    resource: repo://apps/backend/src/mexerica/advisor/budget.ts
  - id: openwiki-source-9108fcae6aead51fa70af20e
    resource: repo://apps/backend/src/mexerica/advisor/experiment.test.ts
  - id: openwiki-source-14df20c0d4a53db1be93c9e6
    resource: repo://apps/backend/src/mexerica/advisor/experiment.ts
  - id: openwiki-source-7cd557d092b81b251574ee8c
    resource: repo://apps/backend/src/mexerica/advisor/pilot.test.ts
  - id: openwiki-source-ebafc27e02cbbd11f4f38440
    resource: repo://apps/backend/src/mexerica/advisor/pilot.ts
  - id: openwiki-source-61c26b3e01505f8f602af18e
    resource: repo://apps/backend/src/mexerica/advisor/protocol.ts
  - id: openwiki-source-5b220c24c9afa13ca2595485
    resource: repo://apps/backend/src/mexerica/advisor/README.md
  - id: openwiki-source-e89f65dc19e5d2e11c2878c7
    resource: repo://apps/desktop/src/mexerica/advisor/AdvisorPreview.tsx
  - id: openwiki-source-318711010b95826d2a31d09f
    resource: repo://apps/desktop/src/mexerica/advisor/preview-copy.test.ts
  - id: openwiki-source-e5d71e9f3ed0a37e88d932d7
    resource: repo://apps/desktop/src/mexerica/advisor/preview-copy.ts
  - id: openwiki-source-862b4194fc9a4bd3025d96a4
    resource: repo://apps/desktop/test-fixtures/advisor/main.tsx
---

# One-shot guidance simulation

`mexerica/advisor` is a local Bun pilot with no product route or runtime
caller. It admits opted-in human chat for one Bot only, without changing the
chosen model, permissions, approvals, or normal turn usage. A safe checkpoint
can request advice after two matching errors in the same step without
progress, or before an action with classified risk.

The in-process turn ledger reserves a known maximum before calling, leaves
the executor's funds available, and reconciles a matching receipt once without
adding a second usage entry for a cost already in executor quota. Uncertain
spend keeps its hold. The adapter gets classified codes and returns validated
suggestions only; stale, cancelled or late advice cannot affect the turn. The
limit is one call, eight seconds and 500 output tokens.

The [pilot notes](../../apps/backend/src/mexerica/advisor/README.md) document
the deterministic exercise for limits and accounting. Its fixed costs,
latencies, reserve and recovery rules are not measurements of model
performance, guidance quality or savings.

## Desktop fixture

The [standalone Desktop fixture](../../apps/desktop/test-fixtures/advisor/main.tsx)
renders an off-by-default Bot setting that shows the simulated guidance cap
before opt-in without reducing the execution reserve. The guidance usage row
stays hidden while off. Chat and usage distinguish advice that was not
requested from a made request whose cost is still unconfirmed and reserved.
The setting, chat notice and usage rows are hidden when the fixture has no
capability. No existing app page, client contract, or usage setting is changed.
