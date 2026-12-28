# Mexerica Cloud customer preview

This preview is local and uses fixtures. The app cannot open a checkout, charge, reserve, change a subscription or provision a computer from it.

## Run the preview

From `apps/desktop`, run `pnpm exec vite --config vite.cloud-preview.config.mjs`. Open `http://127.0.0.1:52396` for the Computers section with a fictitious team. Use `?scenario=changed` to review an updated price, `?scenario=lostStock` for the last available Box going away at confirmation, or `?scenario=suspended` to see a suspended computer whose host still reports online. Use `currency=USD`, `lang=ur`, `theme=light` or `style=classic` to vary the view.

The browser repro uses Chromium and the repository's `playwright-core` dependency. From `apps/desktop`, run `node test-fixtures/cloud/repro.mjs` while the preview is running. Set `CHROMIUM_PATH` to use an installed browser executable, `PLAYWRIGHT_MODULE` to use a different Playwright entry point, or `SCREENSHOT_DIR` to save its three fixture captures.

## Proposed read contract (not exposed by the server)

`GET /teams/:teamId/mexerica-cloud` would deliver a customer projection under the existing team-auth middleware, not the management API or a generic billing summary:

| Read           | What the server may expose                                                                                                                                                                                                                                                                                                  |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hidden`       | Absent capability, old server, or no visible offer or purchase. No price or stock details.                                                                                                                                                                                                                                  |
| `unavailable`  | Reason scoped to the viewer: authorization, supported region, compatible AI, unavailable offer or no slot. Never the stock count or other teams.                                                                                                                                                                            |
| `offer`        | Only for an authorized team purchaser without a competing order, when sales are enabled, the region has a matching slot and compatible AI is verified. Return an opaque quote revision, exact BRL or USD minor units per month, region and advertised capacity. Do not pick billing currency from locale or machine region. |
| `subscription` | Team's customer-facing state and, when known, the current period end; optionally whether AI still needs connecting. Access by team and role, not by provider identity or computer ownership alone. Keep visible for existing customers when sales are off, including while reconciling payment or handling exit.            |

Use authoritative offer/stock eligibility, checkout and renewal reads from their respective owners. Keep computer connection and suspension on the existing catalog (`box.provider` and `box.suspended`). A linked computer reporting online is not itself proof of payment, entitlement, or a first successful task. Do not expose infrastructure identifiers, provider billing references, raw errors, or internal reasons. On an older server the new panel remains absent; a regular Box keeps its existing behavior.

A later purchase adapter must recheck the role, region, AI and quote at the reservation boundary, use the existing idempotent checkout path, and distinguish quote changes, lack of capacity, payment pending, and unknown results. A quote change requires new confirmation, not an automatic retry. Support and export remain directions in the fixture, not actions. No checkout or portal URL is part of this proposed read.

iOS and Android only show the state of a linked Cloud computer on the existing Computers screens. The CLI has no team Computers or subscription command; the Chrome extension has no such surface. None of these clients adds an acquisition action or link. No store review or acceptance is implied.
