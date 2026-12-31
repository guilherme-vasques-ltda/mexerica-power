# Mexerica Cloud customer read

`GET /teams/:teamId/mexerica-cloud` is mounted only by the test app. No deployment route, configuration flag, purchase command, or provider adapter is included.

The route uses the existing sign-in and team membership checks. An authenticated member can read their own team's order or subscription. Only an administrator with a sign-in session can see an offer. Agent and CLI tokens cannot read this endpoint. The read is private and not cached.

| Response       | Meaning                                                                                                                                                                                                                                                                                         |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hidden`       | Sales are off and the team has no order requiring follow-up. A missing endpoint on an older server is also safe to treat as hidden without changing the computer list.                                                                                                                          |
| `unavailable`  | There is no offer for this viewer. The reason uses a fixed public vocabulary; it does not expose a stock count or provider response.                                                                                                                                                            |
| `offer`        | An authorized viewer can review the configured monthly or yearly offer, in BRL for Brazil or USD for another eligible market. The server's verified offer selects the number of computers; callers cannot set it. The stock domain confirms capacity for every unit. This is not a reservation. |
| `subscription` | The team's order or verified commercial state takes priority, even when sales are off. Discrepancies stay blocked; a payment that needs reconciliation does not become another offer. An active period is not a readiness or connectivity signal.                                               |

Offer eligibility receives the verified offer, billing market, region availability and compatible AI from a server-supplied context. The test supplies those facts as fixtures. The route never accepts those facts from headers or request bodies; the optional interval query only selects a cycle available in the verified server offer. Currency comes from the resolved billing market, not language or the stock region.

The optional `interval` query accepts `month` or `year` and defaults to `month`. The price and unit count come from the matching server-configured offer; the yearly period comes from the billing provider.

Technical connection and suspension stay in the existing device catalog. A commercially suspended subscription reports a pending renewal; only the catalog reports whether access to the computer is actually suspended. The projection never returns provider-side identifiers, credentials, checkout URLs, inventory counts, internal reasons or other teams' records.

## Repro

Use an isolated local MongoDB replica set with a disposable database. Point `MONGODB_URI` and `TEST_MONGODB_URI` at it, set `MONGODB_DB` to the disposable database, and run this from `apps/backend`:

```sh
bun test src/mexerica/cloud-customer/routes.mongo.test.ts
```
