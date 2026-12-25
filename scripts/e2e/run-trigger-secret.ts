// A webhook Trigger's secret against a real backend and MongoDB: create and rotate return it, a
// read or a list never does, and rotating replaces it at once.
import { runOnBareBackend } from './bare-backend.ts'

await runOnBareBackend('Trigger secret', async ({ apiUrl, teamId, sessionId, call, check }) => {
  const trigger = await call('POST', '/agent/triggers', {
    teamId,
    name: 'secret check',
    triggerType: 'webhook',
    targetSessionId: sessionId,
    messageTemplate: 'Event: {{payload}}',
  })
  const secret = trigger.webhookSecret as string
  const hook = async (value: string) =>
    (
      await fetch(`${apiUrl}/webhooks/${String(trigger.id)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-webhook-secret': value },
        body: JSON.stringify({ tag: 'S1' }),
      })
    ).status

  check('create returns the secret once', typeof secret === 'string' && secret.length >= 32)
  const read = await call('GET', `/agent/triggers/${String(trigger.id)}?teamId=${teamId}`)

  check('a read by the owner returns no secret', !JSON.stringify(read).includes(secret))
  check('the owner can still manage it', read.canManage === true)
  const list = await call('GET', `/agent/triggers?teamId=${teamId}`)

  check('the list returns no secret', !JSON.stringify(list).includes(secret))
  check('the created secret delivers', (await hook(secret)) === 200)
  const rotated = await call(
    'POST',
    `/agent/triggers/${String(trigger.id)}/rotate-secret?teamId=${teamId}`,
  )

  check('rotate returns a new secret', rotated.webhookSecret && rotated.webhookSecret !== secret)
  check('the old secret is refused at once', (await hook(secret)) === 401)
  check('the new secret delivers', (await hook(rotated.webhookSecret as string)) === 200)
  const after = await call('GET', `/agent/triggers/${String(trigger.id)}?teamId=${teamId}`)

  check(
    'a read after rotating returns no secret',
    !JSON.stringify(after).includes(rotated.webhookSecret as string),
  )
})
