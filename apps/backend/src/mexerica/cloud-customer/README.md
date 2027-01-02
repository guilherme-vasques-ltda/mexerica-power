# Cloud computer customer API

The cloud sale has three modes, set by `MEXERICA_CLOUD_SALE`. With `off`, the default, the routes and worker are not mounted.

- `simulated` is accepted only when `NODE_ENV` is exactly `development` or `test`. Offer, payment page and provider are simulated in this process.
- `test` talks to the private billing service, which alone holds the payment provider's keys and accepts only test ones. This server refuses an answer that is not from the test environment, an offer not marked as a test, and the whole mode on the official server or without `MEXERICA_PUBLIC_BACKEND_URL`. The service's signed notices arrive at `POST /cloud-sale/events` and only name a purchase to read again.

In `test`, the buyer's country is that of the team's last payment, or the one the request came from when this server trusts Cloudflare's location headers. Without a country nothing is offered. The times a late payment is tolerated and files are kept have no default.

Every endpoint below requires the server's ordinary sign-in session. Any member of the team can read its plan and the step of its purchase; offers, payment links and every other request need an administrator. Agent and CLI tokens are not accepted. Responses are private and not cached. The flow can be completed from the web client without a desktop app or an existing device.

## Read the offer and purchase

`GET /teams/:teamId/mexerica-cloud` returns the team's current purchase or subscription when one needs follow-up. Otherwise, it returns the legacy offer response when called without selection fields. To review an audience-specific offer, pass both `audience` (`personal` or `business`) and `people` (a positive whole number); `interval` remains optional (`month` by default, or `year`). The server supplies that selection to the offer source and returns its total `amountMinor` and `units` without deriving either from the browser. A business offer requires a maximum supplied by the source. Personal offers accept exactly one person; a team offer below the active member count returns `409 seats_below_members`.

The selected offer includes `revision`, `currency`, `amountMinor`, `audience`, `people`, `units`, and `maxPeople` for business offers. Simulator answers carry `simulated: true`. The values shown by GET are the reviewed values required by reserve.

The answer also carries, each only when there is something to show:

| Field             | Who            | Meaning                                                                                                                                                                                       |
| ----------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `graceUntil`      | members        | With `renewalDue`: the payment is late and the computer works until then.                                                                                                                     |
| `suspended: true` | members        | With `renewalDue`: the computer stopped. There is no deletion date: `keepUntil` exists only once the subscription ended.                                                                      |
| `plan`            | members        | `audience`, `people`, `interval` and `units` bought; administrators also get `currency` and `amountMinor`.                                                                                    |
| `computers`       | members        | `[{ deviceId }]`, the delivered computers this person may open.                                                                                                                               |
| `refund`          | administrators | `{ status: 'requested' \| 'refunded', at }` of the team: a pending refund first, even from an older purchase, otherwise the latest purchase's. After `refunded` the answer is an offer again. |
| `notifyMe: true`  | administrators | This person waits for the availability e-mail of this team.                                                                                                                                   |

## Reserve a purchase

`POST /teams/:teamId/mexerica-cloud/reserve` accepts `audience`, `people`, `interval`, a unique `attemptKey`, a fixed `returnTo` name (`web` or `desktop`), and the reviewed `revision`, `currency`, `amountMinor`, and `units`. It rejects browser-supplied plan, price, country, or currency facts, recomputes the quote, and returns `409 quote_changed` when it differs. Repeating the same attempt key returns the same order. The server resolves return names to configured URLs; callers cannot provide a URL.

An order reports one of `waiting_payment`, `confirming`, `preparing`, `ready`, or `needs_support`. `ready` requires the linked computer to be connected and able to receive its first message. Only the administrator who opened the payment, by reserving or by resuming, receives its URL, and only while that payment session is payable. Returning from the payment page does not confirm a payment.

## Resume and availability notices

While files are retained, the GET subscription response includes `keepUntil` and, for an administrator, `resumeOffer`: today's offer for the same audience and people, with the same fields as a selected offer. It is absent when no offer is approved.

`POST /teams/:teamId/mexerica-cloud/resume` accepts `attemptKey`, `returnTo`, and the reviewed `revision`, `currency`, `amountMinor`, and `units` of `resumeOffer`. Any current administrator may call it, not only the buyer. Before `keepUntil`, while the purchase is not reclaiming, it opens another payment for the same purchase and computers. The accepted quote is saved with the attempt and becomes the purchase's quote only together with its payment. It answers:

| Code                                          | Meaning                                                                        |
| --------------------------------------------- | ------------------------------------------------------------------------------ |
| `409 quote_changed`                           | The reviewed values are not today's offer. Read it again.                      |
| `409 offer_unavailable`                       | No approved offer now.                                                         |
| `409 needs_support`                           | The offer has another number of computers, or the purchase waits for a person. |
| `409 resume_in_progress`                      | Another attempt is opening a page or has one open.                             |
| `409 payment_confirming`                      | A payment is already being confirmed.                                          |
| `409 attempt_expired`, `409 attempt_conflict` | Start again with a new `attemptKey`.                                           |
| `409 resume_closed`                           | The deadline passed or the computer is being reclaimed.                        |
| `503 payment_page_timeout`                    | The page took too long and was closed. Repeat the same request.                |

`POST /teams/:teamId/mexerica-cloud/notify-me` creates one availability request for the signed-in administrator and offer. `DELETE` on the same path removes it. A worker emails each waiting account once when a computer becomes available, and drops the request of somebody who no longer administers the team; team and account erasure remove the request.

Retention emails go to the team's current administrators, each in their own language, and state the actual `keepUntil` date. A bad address does not stop the others. The simulator uses short reminder times for tests. Reminder times are required settings, must be positive and shorter than `keepMs`, and are not defaulted for a production provider. Each purchase, person, retention deadline, and reminder time is deduplicated; if several reminders are overdue, only the one nearest the deadline is sent. No retention reminder is sent after payment is detected.

## Management billing API

The private management panel can use `POST /v1/billing/summary`, `POST /v1/billing/customers`, `POST /v1/billing/customer`, `POST /v1/billing/payments`, and `POST /v1/billing/plans`. Each request requires `billing.read`; the owner has it, and restricted mode grants it only to the designated owner. With `MEXERICA_CLOUD_SALE` off, all five operations return 404.

`/summary` returns customer counts by current state. `/customers` accepts an optional `search` term (team, person, e-mail, or machine reference), `state`, `limit`, and `cursor`; each row represents one purchase, so a team can appear more than once. `/customer` accepts `teamId`, `purchaseId`, and an optional `paymentsCursor`; it returns the plan, seats, period, state, computers, provider payments, and append-only history for that purchase. Each computer carries its machine only while this purchase holds it. The history names no person.

A state is `needs_support` while the purchase waits for a person, and `pending` when it was paid and the plan was not confirmed yet.

Payment data is read from the sale provider. If it is unavailable, the customer response includes its other fields and sets `payments` to `null`. The response never includes a full card number, provider secret, or IP address.

The customer response also carries `credits`, the team's balance as the sale provider has it now: `purchased`, the credits bought or given, which do not end with the period, and `monthly` (`granted`, `remaining`), `null` when the plan gives none. `credits` is `null` when the provider does not answer. The preview of `grant_credits` carries the same `credits`, read before the grant.

`/payments` lists the payments of every purchase, newest first, in pages of 20. It accepts an optional `group` and `cursor`, and answers `payments` and `nextCursor`. `paid` has the paid ones, `open` the pending, refused and disputed ones, and `returned` those returned in full or in part, so a payment returned in part is in both `paid` and `returned`. Each payment has the fields of the customer response plus `purchaseId`, `team`, and `hasCustomer`. `team` is `null` once the purchase was erased, and only a payment with `hasCustomer` opens with `/customer`.

`/plans` lists the approved offers, one row for each audience and number of people: `units`, `month` and `year` (each a list of `currency` and `minor`, or `null`), `simulated`, and `customers`, how many have it now. `otherCustomers` counts those whose plan is no longer offered. Prices come from the sale provider's offer source; this server holds none.

Both lists answer `503 provider_unavailable` when the provider does not answer.

### Subscription actions

`POST /v1/billing/preview` and `POST /v1/billing/act` require `billing.act`, in addition to the management panel's signed-in owner session. An owner with only `billing.read`, a viewer, and every request while `MEXERICA_CLOUD_SALE` is off cannot use them; the switch-off response is 404.

Both requests name `teamId`, `purchaseId`, `action`, a unique `attemptKey`, the exact current `teamName`, and a short `reason`. `change_plan` accepts only `audience`, `people`, and `interval`; the server gets the approved offer and computed charge from the sale provider. `cancel` also takes `when: "period_end" | "now"`. `undo_cancel`, `suspend`, and `resume` take no more action fields.

`preview` returns the effect, `effectiveAt`, provider-computed `amount`, and, for a plan change, the selected plan. It also returns a two-minute `fingerprint`, its `expiresAt`, and passkey `confirmation` options and ticket. Show this result before asking the operator for the passkey. `act` sends the same action fields plus that `fingerprint`, `expiresAt`, confirmation `ticket`, and passkey `response`; it also requires the team name again. A changed purchase, quote, or computer set answers `409 changed` and needs a fresh preview.

An upgrade applies now; a lower-priced plan takes effect at renewal and can be changed back before then. If the change needs more computers, they are reserved before the provider is charged; no available stock answers `409 no_stock`. A plan that would need fewer computers than the team currently uses answers `409 computers_in_use` with the affected device IDs. The server never releases a computer as part of these actions. A selection below active seats answers `409 seats_in_use`; a missing approved offer answers `409 offer_unavailable`. A plan does not change while the operator suspension holds: `409 operator_suspended`. While an extra computer is still being delivered, another plan change or an immediate cancellation answers `409 busy`.

`cancel` at period end schedules the end. `cancel` now ends the provider subscription without a refund and retains files until `keepUntil`, with the usual retention notices. Operator suspension is independent of payment suspension: either one keeps the computer blocked. `resume` removes only the operator suspension; payment must still be resolved separately, and this action never marks a payment as paid. The customer subscription response is `blocked` while operator suspension remains.

`act` answers `202` with `status: "pending"` if the provider has not confirmed the result; the existing worker retries with the saved idempotency key. The same `attemptKey` is safe to retry. While an action is pending, other actions and a customer resume for that purchase answer `409 busy`.

### Money and credits

`refund` takes `paymentId`, as listed in the purchase's payments, and `amountMinor`. It returns part or all of that payment and changes neither the subscription nor the computers. It also works after the purchase ended or its team was deleted. `preview` answers `refund` with `paidMinor`, `refundedMinor` and `paidAt`. Refunds of one payment never add up to more than was paid: `409 amount_too_high`. Other answers: `409 unknown_payment`, `409 payment_disputed` and `409 payment_changed`.

`grant_credits` takes `credits` and adds them to the team's balance once.

If the provider refuses either one or `change_plan` for good, `act` answers `409 provider_refused`, nothing changes, and a new attempt needs a new `attemptKey`.

If the provider has not answered any management action for an hour, a person is called and the purchase is listed in `waiting` with `action_unanswered` and no actions: everything else on it answers `busy` until then. A refund under way outlives its team's data; only the purchase id, the payment, the amount and the provider key are kept until the provider answers.

### Purchases stopped for a person

`POST /v1/billing/summary` also answers `waitingTotal` and `waiting`, oldest first and at most 100: `purchaseId`, `team`, `boughtAt`, a `reason` code, and the `actions` that purchase accepts now (possibly none). A panel ignores codes it does not know.

These actions use the same `preview` and `act` requests, passkey, and access record. They only change our records: none charges, refunds, or changes anything at the provider, and `act` answers at once. They also work for a team already deleted, except `resume_delivery`.

- `resolve_payment` with `how: "settled"` records that the payment was settled by hand. That invoice never applies to the purchase and never stops it again. It is refused with `409 subscription_active` while the provider still runs the subscription. With `how: "recheck"`, offered only while the payment can still apply, the payment is read again.
- `resolve_handoff` with `how: "resume_delivery"` lets the waiting computers be delivered. With `how: "close_waiting"`, computers never delivered go back to the stock and the purchase continues with the delivered ones.
- `resolve_refund` answers `refund_failed`: the customer's bank sent the money back, sometimes days after the refund was done. It records that the money was returned another way. A purchase that only waited for that refund is closed and its computers go back to the stock; it is refused with `409 subscription_active` while the subscription runs. A delivered purchase also accepts `refund`, to try again. Its row in `waiting` has the `amount` still missing. A new `refund` of that payment settles what it covers, and money recorded as returned another way counts as returned: `refund` accepts only what is left. Both first read what the bank sent back, and answer `503 provider_unavailable` without it.
- `retry_refund` lifts the hold of a refund, so the next pass asks the provider again.

`preview` also answers what is being settled: `payment` (amount, currency, `paidAt`) for `resolve_payment`; `computers` (`paidUnits`, `keptUnits`, `subscriptionContinues`) for `close_waiting`; and `sendsRefund` for `retry_refund`, true when the next pass may return the money. Show them before the passkey.

Closing what waits does not change the charge. While a subscription charges for more computers than it delivered, the purchase stays in `waiting` with `paying_for_undelivered` and the actions `change_plan`, `cancel` and `refund`.

A late payment may leave its subscription running. `cancel` with `when: "now"` ends it, keeps the files' date as it was, and then the payment can be settled.

A deleted team's name is not shown, so for it `teamName` is the team's id.

Other answers: `409 changed` when the reason to act is gone, `409 payment_changed` when the subscription is not paid and active, `409 payment_disputed`, `409 team_deleted`, `409 busy`, and `503 provider_unavailable`. If the cause is still there, the purchase stops again and a person is called again.

## Test

Use an isolated local MongoDB replica set with a disposable database. Point `MONGODB_URI` and `TEST_MONGODB_URI` at it, set `MONGODB_DB` to that database, and run from `apps/backend`:

```sh
bun test src/mexerica/cloud-customer src/mexerica/cloud-commerce src/mexerica/cloud-sale-simulator
```
