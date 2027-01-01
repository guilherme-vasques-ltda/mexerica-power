# Mexerica Cloud in Desktop Settings

Desktop Settings → Team → Plan and usage → Billing reads `GET /teams/:teamId/mexerica-cloud`. It hides the Cloud section for `hidden` and legacy 404 answers, shows retry for a failed read, and shows a plan and purchase authority to non-administrators. The standalone preview fixture below still uses local, invented data and does not call the purchase API.

The server-side customer API is available only with `MEXERICA_CLOUD_SALE=simulated`, and that mode is accepted only when `NODE_ENV` is exactly `development` or `test`. No live provider or production sale is enabled.

## Purchase and subscription states

An administrator reviews an offer selected by audience, people and interval. Desktop reads it again at confirmation and sends the shown `revision`, `currency`, `amountMinor` and `units` with the attempt key. A changed quote returns to the screen for another confirmation; Desktop never resends it automatically. A business offer's people stepper stops at `maxPeople`; if the team has more active members than the selected count, Desktop says how many people the team has. When stock is unavailable, **Notify me** can be added or removed.

The screen follows GET, not the checkout return, to decide whether payment succeeded. It polls while payment or preparation is in progress and opens only a `paymentUrl` returned for the signed-in administrator. States are waiting for payment, confirming, preparing, connecting, ready, payment due, suspended, ending, ended, needs support, refund in progress and refunded. A ready computer can be opened only when its `deviceId` is in `computers`; a missing plan or inaccessible computer is not inferred.

For `renewalDue`, `graceUntil` means the computer still works until that local date and time. With `suspended`, the computer stopped and no deletion date is shown. An ended subscription shows `keepUntil` in the person's time zone; only an administrator's `resumeOffer` enables resume. Resume submits exactly `attemptKey`, `returnTo: "desktop"`, `revision`, `currency`, `amountMinor` and `units`. A `quote_changed` error refreshes the offer and waits for another confirmation. `offer_unavailable` and `resume_closed` remove the action after GET refresh; `resume_in_progress` and `payment_confirming` show the current state; `payment_page_timeout` permits retrying with the same attempt key; expired or conflicting attempts get a new key; `needs_support` points to Support.

## Run the standalone preview fixture

From `apps/desktop`, run `pnpm exec vite --config vite.cloud-preview.config.mjs`. Open `http://127.0.0.1:52396` for the Computers section with a fictitious team. Use `?scenario=changed` to review an updated offer, `?scenario=lostStock` for the last available computer going away at confirmation, or `?scenario=suspended` to see a suspended computer whose host still reports online. Use `currency=USD`, `lang=ur`, `theme=light` or `style=classic` to vary the view.

Append `mode=customer` to render the production Settings component against a local fake transport. Use `scenario=resume` for the retention and resume offer, or `scenario=ready` for delivered computers. For example, `?mode=customer&lang=pt-BR&theme=light` shows the purchase screen without signing in or calling a server.

The browser repro uses Chromium and the repository's `playwright-core` dependency. From `apps/desktop`, run `node test-fixtures/cloud/repro.mjs` while the preview is running. Set `CHROMIUM_PATH` to use an installed browser executable, `PLAYWRIGHT_MODULE` to use a different Playwright entry point, or `SCREENSHOT_DIR` to save its fixture captures, including pt-BR light and dark purchase screenshots.

## Simulated server API

All server routes require a normal sign-in session. Any member can read the team's plan; everything else needs an administrator role in the team. Agent and CLI tokens are refused. With the switch off, these routes and the worker are not mounted.

`GET /teams/:teamId/mexerica-cloud` returns a current purchase or subscription that needs follow-up, or an offer. The optional `audience` and `people` query fields select a source-provided `personal` or `business` offer; `interval` accepts `month` or `year`. Without the selection fields, the existing offer response is preserved. The source owns the total amount and unit count. A business offer needs a source-provided maximum, and the selected number of people must cover the team's active members.

`POST /teams/:teamId/mexerica-cloud/reserve` accepts the reviewed offer fields, an idempotency key, and `returnTo: "web"` or `"desktop"`. The server recomputes the offer, reserves capacity transactionally, and resolves the return name to a configured URL. A changed quote requires a new review. The order reports `waiting_payment`, `confirming`, `preparing`, `ready`, or `needs_support`; `ready` requires a connected computer that can receive a first message. Only the administrator who reserved it gets its payable payment URL.

`POST /teams/:teamId/mexerica-cloud/resume` opens another payment for the same purchase and computer before `keepUntil`, unless reclaiming has begun. GET includes the retention deadline. `POST` and `DELETE /teams/:teamId/mexerica-cloud/notify-me` add or remove the administrator's availability request. Availability and retention messages use the existing email sender and localized copy; retention messages include the deadline date and stop after payment.

The Desktop is the only client surface with this acquisition and resume UI in this change. iOS, Android, CLI and the extension stay out of scope. The simulated offer and checkout are for server development and tests only.
