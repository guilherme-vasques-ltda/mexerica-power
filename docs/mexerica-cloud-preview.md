# Mexerica Cloud customer preview

The Desktop preview remains local and uses fixtures. It does not call the server purchase API. The server-side customer API is available only with `MEXERICA_CLOUD_SALE=simulated`, and that mode is accepted only when `NODE_ENV` is exactly `development` or `test`. No live provider or production sale is enabled.

## Run the preview

From `apps/desktop`, run `pnpm exec vite --config vite.cloud-preview.config.mjs`. Open `http://127.0.0.1:52396` for the Computers section with a fictitious team. Use `?scenario=changed` to review an updated offer, `?scenario=lostStock` for the last available computer going away at confirmation, or `?scenario=suspended` to see a suspended computer whose host still reports online. Use `currency=USD`, `lang=ur`, `theme=light` or `style=classic` to vary the view.

The browser repro uses Chromium and the repository's `playwright-core` dependency. From `apps/desktop`, run `node test-fixtures/cloud/repro.mjs` while the preview is running. Set `CHROMIUM_PATH` to use an installed browser executable, `PLAYWRIGHT_MODULE` to use a different Playwright entry point, or `SCREENSHOT_DIR` to save its three fixture captures.

## Simulated server API

All server routes require a normal sign-in session. Any member can read the team's plan; everything else needs an administrator role in the team. Agent and CLI tokens are refused. With the switch off, these routes and the worker are not mounted.

`GET /teams/:teamId/mexerica-cloud` returns a current purchase or subscription that needs follow-up, or an offer. The optional `audience` and `people` query fields select a source-provided `personal` or `business` offer; `interval` accepts `month` or `year`. Without the selection fields, the existing offer response is preserved. The source owns the total amount and unit count. A business offer needs a source-provided maximum, and the selected number of people must cover the team's active members.

`POST /teams/:teamId/mexerica-cloud/reserve` accepts the reviewed offer fields, an idempotency key, and `returnTo: "web"` or `"desktop"`. The server recomputes the offer, reserves capacity transactionally, and resolves the return name to a configured URL. A changed quote requires a new review. The order reports `waiting_payment`, `confirming`, `preparing`, `ready`, or `needs_support`; `ready` requires a connected computer that can receive a first message. Only the administrator who reserved it gets its payable payment URL.

`POST /teams/:teamId/mexerica-cloud/resume` opens another payment for the same purchase and computer before `keepUntil`, unless reclaiming has begun. GET includes the retention deadline. `POST` and `DELETE /teams/:teamId/mexerica-cloud/notify-me` add or remove the administrator's availability request. Availability and retention messages use the existing email sender and localized copy; retention messages include the deadline date and stop after payment.

The desktop, mobile, CLI and extension clients do not add an acquisition action in this change. The simulated offer and checkout are for server development and tests only.
