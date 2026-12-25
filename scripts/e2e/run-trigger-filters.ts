// Webhook Trigger payload filters against a real backend and MongoDB: a delivery that fails the
// rules starts no turn, one that passes does, and the rules can be changed and cleared.
import { runOnBareBackend } from './bare-backend.ts'
import { until } from './processes.ts'

import type { Json } from './bare-backend.ts'

await runOnBareBackend(
  'Trigger filters',
  async ({ apiUrl, token, teamId, sessionId, call, count, check }) => {
    const make = (filters?: unknown) =>
      call('POST', '/agent/triggers', {
        teamId,
        name: 'pr events',
        triggerType: 'webhook',
        targetSessionId: sessionId,
        messageTemplate: 'PR event: {{payload}}',
        ...(filters === undefined ? {} : { payloadFilters: filters }),
      })
    const hook = async (trigger: Json, body: unknown) => {
      const response = await fetch(`${apiUrl}/webhooks/${String(trigger.id)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-webhook-secret': trigger.webhookSecret },
        body: JSON.stringify(body),
      })

      return { status: response.status, body: (await response.json()) as Json }
    }
    // No runtime is set up here, so a delivery that reaches the Trigger's turn fails there, loudly.
    const fires = () => count('webhook.trigger_execution_failed')
    const rules = [
      { path: 'action', in: ['opened', 'synchronize'] },
      { path: 'sender.login', notIn: ['ci[bot]'] },
    ]
    const trigger = await make(rules)

    check('the rules are stored with the Trigger', trigger.payloadFilters?.length === 2)
    const labeled = await hook(trigger, { action: 'labeled', sender: { login: 'me' }, tag: 'E1' })

    check(
      'a delivery outside the allowlist is answered as filtered',
      labeled.status === 200 && labeled.body.reason === 'filtered',
      JSON.stringify(labeled.body),
    )
    const bot = await hook(trigger, { action: 'opened', sender: { login: 'ci[bot]' }, tag: 'E2' })

    check('a delivery from an excluded sender is filtered', bot.body.reason === 'filtered')
    const opened = await hook(trigger, { action: 'opened', sender: { login: 'me' }, tag: 'E3' })

    check('a matching delivery is accepted', opened.status === 200 && opened.body.ok === true)
    await until('the matching delivery to start its turn', async () => fires() === 1)
    check('filtered deliveries started no turn', fires() === 1)

    await call('PATCH', `/agent/triggers/${String(trigger.id)}`, { teamId, payloadFilters: [] })
    const cleared = await call('GET', `/agent/triggers/${String(trigger.id)}?teamId=${teamId}`)

    check('an empty list removes the rules', cleared.payloadFilters === undefined)
    const all = await hook(trigger, { action: 'labeled', sender: { login: 'me' }, tag: 'E4' })

    await until('the unfiltered delivery to start its turn', async () => fires() === 2)
    check('with no rules every delivery fires again', all.body.ok === true && !all.body.skipped)
    const bad = await fetch(`${apiUrl}/agent/triggers`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({
        teamId,
        name: 'bad',
        triggerType: 'webhook',
        targetSessionId: sessionId,
        messageTemplate: 'x',
        payloadFilters: [{ path: 'a', regex: '.*' }],
      }),
    })

    check('an expression-like rule is refused', bad.status === 400, String(bad.status))
  },
)
