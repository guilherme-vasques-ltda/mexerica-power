# Cloud computer customer API

The cloud sale is available only when `MEXERICA_CLOUD_SALE=simulated`; that mode is accepted only when `NODE_ENV` is exactly `development` or `test`. With the switch off, the routes and worker are not mounted. The simulator's offer and payment page are test-only.

Every endpoint below requires the server's ordinary sign-in session. Any member of the team can read its plan and the step of its purchase; offers, payment links and every other request need an administrator. Agent and CLI tokens are not accepted. Responses are private and not cached. The flow can be completed from the web client without a desktop app or an existing device.

## Read the offer and purchase

`GET /teams/:teamId/mexerica-cloud` returns the team's current purchase or subscription when one needs follow-up. Otherwise, it returns the legacy offer response when called without selection fields. To review an audience-specific offer, pass both `audience` (`personal` or `business`) and `people` (a positive whole number); `interval` remains optional (`month` by default, or `year`). The server supplies that selection to the offer source and returns its total `amountMinor` and `units` without deriving either from the browser. A business offer requires a maximum supplied by the source. Personal offers accept exactly one person; a team offer below the active member count returns `409 seats_below_members`.

The selected offer includes `revision`, `currency`, `amountMinor`, `audience`, `people`, `units`, and `maxPeople` for business offers. Simulator answers carry `simulated: true`. The values shown by GET are the reviewed values required by reserve.

## Reserve a purchase

`POST /teams/:teamId/mexerica-cloud/reserve` accepts `audience`, `people`, `interval`, a unique `attemptKey`, a fixed `returnTo` name (`web` or `desktop`), and the reviewed `revision`, `currency`, `amountMinor`, and `units`. It rejects browser-supplied plan, price, country, or currency facts, recomputes the quote, and returns `409 quote_changed` when it differs. Repeating the same attempt key returns the same order. The server resolves return names to configured URLs; callers cannot provide a URL.

An order reports one of `waiting_payment`, `confirming`, `preparing`, `ready`, or `needs_support`. `ready` requires the linked computer to be connected and able to receive its first message. Only the administrator who reserved the purchase receives its payment URL, and only while that payment session is payable. Returning from the payment page does not confirm a payment.

## Resume and availability notices

`POST /teams/:teamId/mexerica-cloud/resume` accepts `attemptKey` and `returnTo`. Before `keepUntil`, while the purchase is not reclaiming, it opens another payment for the same purchase and computer. The route returns `409 resume_closed` after the deadline or while reclaiming; the GET subscription response includes `keepUntil` while files are retained.

`POST /teams/:teamId/mexerica-cloud/notify-me` creates one availability request for the signed-in administrator and offer. `DELETE` on the same path removes it. A worker emails each waiting account once when a computer becomes available; team and account erasure remove the request.

Retention emails state the actual `keepUntil` date. The simulator uses short reminder times for tests. Reminder times are required settings, must be positive and shorter than `keepMs`, and are not defaulted for a production provider. Each purchase, retention deadline, and reminder time is deduplicated; if several reminders are overdue, only the one nearest the deadline is sent. No retention reminder is sent after payment is detected.

## Test

Use an isolated local MongoDB replica set with a disposable database. Point `MONGODB_URI` and `TEST_MONGODB_URI` at it, set `MONGODB_DB` to that database, and run from `apps/backend`:

```sh
bun test src/mexerica/cloud-customer src/mexerica/cloud-commerce src/mexerica/cloud-sale-simulator
```
