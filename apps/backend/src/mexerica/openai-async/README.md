# Private OpenAI text jobs (preview)

These jobs run on the existing BullMQ agenda. A worker polls OpenAI independently
of the optional webhook, including after a restart. Webhooks only wake a saved
response ID; they cannot submit work, choose a credential or deliver content.

## Deployment

On by default; set `MEXERICA_OPENAI_ASYNC=false` to opt out. New jobs also require the Redis-backed
agenda and the existing Linode BYOK envelope key. Keep the previous envelope
key during rotation until these short-lived jobs expire. Disabling new jobs does
not disable result reads, cancellation, deletion or background cleanup.

Optionally configure an OpenAI project to send `response.completed`,
`response.failed`, `response.incomplete` and `response.cancelled` to
`POST /mexerica-openai-async/webhook`, with its signing secret configured on the
server. The server verifies the raw body and timestamp and keeps delivery IDs
for two days. Projects without that webhook and all batches use polling.

The provider's [background guide](https://developers.openai.com/api/docs/guides/background),
[webhooks guide](https://developers.openai.com/api/docs/guides/webhooks),
[Batch guide](https://developers.openai.com/api/docs/guides/batch) and
[data controls](https://developers.openai.com/api/docs/guides/your-data) describe
provider availability and retention. The ceiling uses the published full context
at undiscounted [model rates](https://developers.openai.com/api/docs/models/gpt-5.4-mini)
and the hard output limit. Review those rates before enabling the preview; the
ceiling is per job, not an account-wide spending limit or a provider invoice.

## Client contract v1

Check `GET /mexerica-openai-async/capabilities` with an app session. Hide this
feature if the route is absent or `openAIAsync.version` is not `1`. Bind
subsequent calls to the same person's session and current team:

| Relative to `/mexerica-openai-async/teams/:teamId` | Meaning                                                                                                                                                                                                                                                                                                                                                                               |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /jobs`                                       | `{id, kind, input, apiKey, maxCostMicros, acceptProviderRetention: true}`. `id` is a stable lowercase UUID supplied by the client. `kind` is `response` or `batch`; `input` is an array of text (exactly one for a single response). `apiKey` is the person's own API project key, obtained privately from their Vault, not chat or ChatGPT login. The limit is in millionths of USD. |
| `GET /jobs/:id`                                    | Status, conservative cost bound, expiration and any available text items. Render text as untrusted output, not an action; missing batch items are not successes.                                                                                                                                                                                                                      |
| `POST /jobs/:id/cancel`                            | Requests cancellation (202). Poll the job; parts that already ran may still be available and chargeable.                                                                                                                                                                                                                                                                              |
| `DELETE /jobs/:id`                                 | Hides content immediately (202). Cancels active work and removes accessible provider artifacts asynchronously. `202` is not a remote-deletion confirmation.                                                                                                                                                                                                                           |
| `GET /notices`                                     | Up to 50 unread completion records, with job ID, kind and outcome only.                                                                                                                                                                                                                                                                                                               |
| `POST /notices/:id/seen`                           | Marks the signed-in person's notice read (204).                                                                                                                                                                                                                                                                                                                                       |

Retry an interrupted submission with the _same_ UUID and payload. Keep that ID
on the device to recover the status when reopening the app. There is no automatic
resubmission if OpenAI may have accepted the request but the server did not get
its ID. The user can evaluate the result before approving a new job. The result
and deduplication receipt expire after seven days. There is no migration of private
jobs in a team export; download any results you need before deletion.

`uncertain` is terminal locally; it does not assert that OpenAI did not run or
charge the request. For example, the response may have expired before the
server could retrieve it. If the credential is revoked or denied, local deletion
still completes, but the server cannot confirm removal from OpenAI. Provider
expiration bounds temporary responses and Batch input/output files. The provider
can still retain billing and abuse-monitoring records. Push is best effort;
the notice inbox is durable.
Clients that do not recognize the new push kind can still use that inbox once
they support the v1 contract.
