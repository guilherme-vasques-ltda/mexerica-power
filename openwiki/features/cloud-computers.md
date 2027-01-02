---
type: feature
title: Cloud computers
description: Cloud computers and sandboxes — a cloud computer that a team's work runs on, the sandboxes a Bot uses to run commands, how each is chosen and bound to a team, and the purchase side that sells a cloud computer, with the state each purchase passes through and the file that owns each step.
tags: [cloud, sandbox, purchase, checkout, stock, billing]
generated: { by: "unspecified", at: "2027-01-02T00:00:00.000Z" }
sources:
  - id: openwiki-source-d34fc340d161f8944d795ef6
    resource: repo://apps/backend/src/config/mexerica-cloud-sale.ts
  - id: openwiki-source-34e822f92d5c7074d9fc4bcf
    resource: repo://apps/backend/src/config/mexerica-cloud-work.ts
  - id: openwiki-source-3098cb127fc9e75abf536b41
    resource: repo://apps/backend/src/mexerica/cloud-agent/contract.ts
  - id: openwiki-source-ec63e643b2308adb316b179b
    resource: repo://apps/backend/src/mexerica/cloud-checkout/checkout-transitions.ts
  - id: openwiki-source-f5281d4b6f014089ba50e81c
    resource: repo://apps/backend/src/mexerica/cloud-checkout/store.ts
  - id: openwiki-source-55f9268b9277437ad03743de
    resource: repo://apps/backend/src/mexerica/cloud-commerce/checkout.ts
  - id: openwiki-source-7a2e0f28592e04f89ac460a6
    resource: repo://apps/backend/src/mexerica/cloud-customer/README.md
  - id: openwiki-source-d7f023e2a56ae0760349449d
    resource: repo://apps/backend/src/mexerica/cloud-sale/event-routes.ts
  - id: openwiki-source-3a0c4a50ab181d4c4c3054ce
    resource: repo://apps/backend/src/mexerica/cloud-stock/store.ts
  - id: openwiki-source-5a78392bc5376e206cad5826
    resource: repo://apps/backend/src/mexerica/cloud-work/availability.ts
  - id: openwiki-source-bb89e3980e38babcc48ecc2f
    resource: repo://apps/backend/src/mexerica/cloud-work/base.ts
  - id: openwiki-source-5f8ad88398f844ad107aa4f8
    resource: repo://apps/backend/src/mexerica/cloud-work/kept.ts
  - id: openwiki-source-8e531f515c67ab787612395b
    resource: repo://apps/backend/src/mexerica/cloud-work/sweep.ts
  - id: openwiki-source-8f9a63545806e9c151f5b782
    resource: repo://apps/backend/src/mexerica/sandbox-router/index.ts
verified:
  - by: openwiki/0.9.0
    at: 2027-01-02T03:47:45.734Z
---

# Cloud computers

A cloud computer is a computer that Mexerica runs in a provider's data centre
for a team. A team's work can run on one, and a person can ask for one of
their own. A sandbox is a smaller thing: a disposable environment where a Bot
runs a command. Both are built on the same provider drivers.

The server code is split across several folders under
`apps/backend/src/mexerica/`:

- `cloud-work/` decides when a team's work may start on a cloud computer and
  keeps the record of the time it runs.
- `cloud-agent/` is the server side of the small agent a cloud computer runs.
  The agent enrolls with the server and sends signed signals.
- `cloud-stock/` keeps prepared cloud computers in stock until an order takes one.
- `cloud-binding/` links a cloud computer to a team once it is bought or claimed.
- `sandbox/`, `sandbox-run/`, `sandbox-providers/` and `sandbox-router/` hold
  the sandboxes: the candidates, the choice, the run and the provider drivers.
- `packages/sandbox/` is a small package that exposes the provider drivers.

The purchase side is in `cloud-commerce/`, `cloud-checkout/`, `cloud-sale/`
and `cloud-customer/`, with `cloud-history/` and `cloud-recovery/` holding the
record of what happened.

## Switches

| Variable              | Default | Effect                                       |
| --------------------- | ------- | -------------------------------------------- |
| `MEXERICA_CLOUD_WORK` | `false` | lets a team's work start on a cloud computer |
| `MEXERICA_CLOUD_SALE` | `off`   | `off`, `simulated` or `test` for the sale    |

`mexericaCloudWorkConfig` in `apps/backend/src/config/mexerica-cloud-work.ts`
reads the work switch. The provider key and the limits for this feature are read
from the same file. If the switch is on without its key, the config throws at
startup. When the switch is off, nothing new starts, but existing cloud
computers are still ended.

`mexericaCloudSaleConfig` in `apps/backend/src/config/mexerica-cloud-sale.ts`
reads the sale mode. It accepts only `off`, `simulated` or `test`. `simulated`
is accepted only in `development` or `test`, where the offer and payment page
run inside the process. `test` calls a separate billing service that holds only
test keys. `cloudSaleEnabled` is true for any mode other than `off`.

## Cloud work

There are two kinds:

- **The computer of one piece of work.** `cloud-work/computer.ts` orders it the
  first time and starts it again after it slept. `cloud-work/sweep.ts` looks at
  each one that is on every minute and puts an unused one to sleep. When the work
  is delivered the computer goes, and its files stay in `mexerica_cloud_kept`
  (`cloud-work/kept.ts`). The next computer for that work starts from them.
- **A person's own.** `cloud-work/base.ts` has the rules. It keeps its files from
  one Task to the next and sleeps with its disk. Only the person removes it.

`cloudAvailability` in `cloud-work/availability.ts` answers whether the next
piece of a team's work may go to a cloud computer. It only reads. It returns a
reason when it refuses: `off`, `no_plan`, `no_hours` or `busy`. The same reasons
come back when a start is actually attempted.

## The cloud agent and enrolment

A cloud computer is enrolled by its own agent. The agent signs each signal with
an Ed25519 key. `cloud-agent/contract.ts` holds the constants: a 30 second signal
interval, a one minute clock skew limit, and a ten minute enrolment time limit.
`cloud-agent/signal.ts` checks the signature against the body and a fixed domain
string. The sender never names itself. The server knows it by the key that
signed.

The agent's records are kept in `mexerica_cloud_agent_machines`.

## Stock and binding

`cloud-stock/` holds cloud computers that are prepared before anyone buys them.
A stock cloud computer belongs to nobody until an order links it to a team. It is
in stock only while no order holds it. The collections are
`mexerica_cloud_stock_machines` and `mexerica_cloud_stock_orders`
(`cloud-stock/store.ts`). An order is `reserved`, then `linked`, then `closed`.

`cloud-binding/claim.ts` runs when a linked cloud computer asks for its place in
the team. The request is signed with the enrolment key. The answer is a
one-time join token for the order's own device, which the existing join flow
redeems.

## Sandboxes

A sandbox is a place where a Bot runs a command. Each candidate is described by
`SandboxCandidate` in `sandbox-router/index.ts`. A candidate has a provider, a
kind such as `personal`, `stock`, `nested` or `external`, whether it is available,
its capabilities, and an optional priority.

`routeSandbox` in the same file keeps only the candidates that are available and
have every capability the request needs. It then ranks the rest by kind, by
preference and by priority, and picks the first. The run itself is in
`sandbox-run/run.ts`, where `run` sends the command through the existing local
execution path and its command guard.

The provider drivers are in `sandbox-providers/providers.ts`. `sdkNames` lists
the providers the package can drive. `packages/sandbox/src/index.ts` exposes the
drivers as `sdkDrivers`. Each provider needs its own credential, which comes from
the environment.

## The purchase

A purchase moves through several states. Each state is owned by one file.

1. **Reserve.** A stock order is held for a team. `canStartCheckout` in
   `cloud-commerce/checkout.ts` allows a checkout only while the order is
   `reserved`, has a team and has not expired. The reserve request must repeat
   the reviewed quote; the server recomputes it and answers `quote_changed` when
   they differ.
2. **Payment.** The checkout record in `mexerica_cloud_checkouts` moves through
   `pending`, `sent`, `open`, `linked`, `released` and `closed`. The phase
   values are in `cloud-checkout/store.ts`. `linkedCheckout` and
   `releaseCheckout` in `cloud-checkout/checkout-transitions.ts` change the
   phase. `releaseCheckout` does it in one transaction with the order.
3. **Payment events.** The billing service calls `POST /cloud-sale/events` with
   a signed notice that names a purchase to read again (`cloud-sale/event-routes.ts`).
   Events are kept in `mexerica_cloud_sale_events`. A notice never carries the
   result itself.
4. **Preparing and ready.** The person sees one of `waiting_payment`,
   `confirming`, `preparing`, `ready` or `needs_support`, as the customer API
   reports it (`cloud-customer/README.md`). `ready` needs the linked cloud
   computer to be connected. Returning from the payment page does not confirm a
   payment.
5. **Refund.** A refund request is kept in `mexerica_cloud_refund_requests`.
   The refund files in `cloud-checkout/` (`refund.ts`, `refund-finish.ts`,
   `refund-late.ts`) move it to its end.
6. **Renewal and end.** Renewals are in `cloud-commerce/renewal*.ts`. A
   subscription that ends is recorded in `mexerica_cloud_subscription_endings`.
   Files are kept for a limited time after the end (`keepUntil` in the customer
   API), and the reclaim files in `cloud-stock/` handle what is left.

Operator notices go to `mexerica_cloud_operator_notices`. Billing actions that
need a person's review are in `mexerica_cloud_billing_actions`.

## Owners at a glance

- `cloud-commerce/`: the offer, the checkout preview and renewals.
- `cloud-checkout/`: the checkout record, its phases and refunds.
- `cloud-sale/`: the sale runtime, the billing service client and its events.
- `cloud-customer/`: the routes a buyer and an administrator call.
- `cloud-stock/`: stock, orders and reclaiming.
- `cloud-binding/`: the link between a cloud computer and a team.

## What is easy to break

- The purchase has two records that must change together: the order and the
  checkout. Changing one without the other leaves a stock cloud computer held
  by nobody or sold twice. Use the helpers in `checkout-transitions.ts`.
- A payment event is a pointer, not a result. Code that trusts the event body
  to mark a purchase paid skips the billing service's answer.
- Quotes must be recomputed on the server. A client-supplied amount is never used.
- The sandbox candidate list is a contract. A new kind must also have a place in
  `routeSandbox`, or it is never chosen.
- `cloud-work` is the only place that decides a start. The picker and the
  sending path both read its answer, so a new path must read it too.

## Related pages

- [Devices and runtimes](../backend/devices-and-runtimes.md) for how a cloud computer shows up as a device.
- [Data model and persistence](../backend/data-model-and-persistence.md) for how collections are named and cleaned.
- [Authentication and identity](../backend/auth-and-identity.md) for the team roles the purchase routes check.
- [Features index](index.md) lists the other feature pages.
