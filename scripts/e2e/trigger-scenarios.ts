// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Scenarios about a Task's Triggers: scheduled, and webhooks a monitoring sender calls.
import { join } from 'node:path'

import { agentEvents, agentLog } from './agent-log.ts'
import { inDatabase } from './database.ts'
import { rest } from './leave-helpers.ts'
import { artifacts, until } from './processes.ts'
import { stopTurn } from './turn-controls.ts'
import { newTask, send } from './ui.ts'

import type { Stack } from './stack.ts'
import type { Scenario } from './ui.ts'

export type Trigger = {
  id: string
  enabled: boolean
  consecutiveFailures?: number
  executionAuthorizationError?: string
}

/** The Task whose first message carries `marker`. */
export async function taskWith(stack: Stack, marker: string): Promise<string> {
  const api = rest(stack, stack.token)
  const search = encodeURIComponent(marker)
  const { conversations } = await api<{ conversations: { sessionId: string }[] }>(
    'GET',
    `/agent/conversations?teamId=${stack.teamId}&search=${search}`,
  )
  const sessionId = conversations[0]?.sessionId

  if (!sessionId) throw new Error(`No Task starts with ${marker}`)

  return sessionId
}

async function fireUntilPaused(stack: Stack, trigger: Trigger) {
  const api = rest(stack, stack.token)
  const path = `/agent/triggers/${trigger.id}`
  const team = `teamId=${stack.teamId}`
  const read = () => api<Trigger>('GET', `${path}?${team}`)

  for (let fire = 1; fire <= 5; fire++) {
    await api('POST', `${path}/test-fire?${team}`)
    await until(
      `failure ${String(fire)} to be recorded`,
      async () => (await read()).consecutiveFailures === fire,
    )
    if (fire < 5 && !(await read()).enabled)
      throw new Error(`${String(fire)} failures paused the Trigger`)
  }

  await until('the fifth failure to pause the Trigger', async () => !(await read()).enabled)

  return read()
}

export async function createTrigger(
  stack: Stack,
  sessionId: string,
  name: string,
  message: string,
) {
  return rest(stack, stack.token)<Trigger>('POST', '/agent/triggers', {
    teamId: stack.teamId,
    targetSessionId: sessionId,
    name,
    triggerType: 'cron',
    cronExpression: '0 * * * *',
    messageTemplate: message,
  })
}

export async function runTriggeredTurn(
  stack: Stack,
  sessionId: string,
  message: string,
  marker: string,
) {
  const trigger = await createTrigger(stack, sessionId, `E2E ${marker}`, message)
  const api = rest(stack, stack.token)
  const route = `/agent/triggers/${trigger.id}`

  try {
    await api('POST', `${route}/test-fire?teamId=${stack.teamId}`)
    await until(`the triggered turn ${marker} to finish`, async () =>
      agentEvents(stack).includes(`finish E2E_DELIVERY:${marker}`),
    )

    return await api<Trigger>('GET', `${route}?teamId=${stack.teamId}`)
  } finally {
    await api('DELETE', `${route}?teamId=${stack.teamId}`)
  }
}

export type Hook = Trigger & { webhookSecret: string }

export async function createWebhook(stack: Stack, sessionId: string, name: string, extra = {}) {
  return rest(stack, stack.token)<Hook>('POST', '/agent/triggers', {
    teamId: stack.teamId,
    targetSessionId: sessionId,
    name,
    triggerType: 'webhook',
    messageTemplate: 'Alert {{payload.state}} {{payload.hold}} {{payload.marker}}',
    ...extra,
  })
}

/** One delivery as a sender makes it, signed with the Trigger's secret. */
export async function deliver(
  stack: Stack,
  hook: Hook,
  payload: { id: string; [key: string]: string },
) {
  const response = await fetch(`${stack.apiUrl}/webhooks/${hook.id}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Webhook-Secret': hook.webhookSecret },
    body: JSON.stringify({ hold: '', ...payload, marker: `E2E_DELIVERY:${payload.id}` }),
  })

  return {
    status: response.status,
    retryAfter: response.headers.get('Retry-After'),
    body: (await response.json()) as { ok: boolean; reason?: string },
  }
}

export const triggerScenarios: Scenario[] = [
  {
    // #3160: a Trigger whose turns could never succeed kept firing, and its owner was never told.
    name: 'a Trigger that keeps failing for a lasting reason pauses and says why; a passing one keeps running',
    run: async (page, stack) => {
      await newTask(page)
      await send(page, 'Home of the Triggers E2E_DELIVERY:trigger-home')
      await page.getByText('ACK E2E_DELIVERY:trigger-home').waitFor()
      const sessionId = await taskWith(stack, 'E2E_DELIVERY:trigger-home')

      const tooLong = await createTrigger(
        stack,
        sessionId,
        'Hourly report',
        'Report E2E_TOO_LONG E2E_DELIVERY:trigger-too-long',
      )
      const paused = await fireUntilPaused(stack, tooLong)

      const notice =
        'Paused after 5 runs in a row failed. This conversation is too long for the model. Start a new Task, or switch to a model with a larger context. Then turn the Trigger back on.'

      if (paused.enabled || paused.executionAuthorizationError !== notice)
        throw new Error('The Trigger did not show that the conversation was too long')

      const toggle = page.getByRole('button', { name: /job summary$/ }).first()
      const summary = page.getByLabel('Job summary', { exact: true })

      if (await summary.isVisible()) await toggle.click()
      await toggle.click()
      await summary.getByText(notice).waitFor()
      await page.waitForTimeout(1_000)
      await page.screenshot({ path: join(artifacts, 'trigger-paused.png') })
      await toggle.click()

      await send(page, `Show it E2E_TRIGGER_CARD:${tooLong.id} E2E_DELIVERY:trigger-card`)
      await page.getByText('ACK E2E_DELIVERY:trigger-card').waitFor()
      const card = page.getByRole('region', { name: 'Trigger Hourly report' })

      await card.getByText(notice).waitFor()
      await card.scrollIntoViewIfNeeded()
      await page.screenshot({ path: join(artifacts, 'trigger-card-paused.png') })

      const healthy = await runTriggeredTurn(
        stack,
        sessionId,
        'Report E2E_DELIVERY:trigger-healthy',
        'trigger-healthy',
      )

      if (!healthy.enabled) throw new Error('A successful Trigger was paused')
    },
  },
  {
    // #3703: a delivery within a minute of the one before got 200 rate_limited and was dropped.
    name: 'webhook alerts seconds apart all reach the Task, the later ones together after the running turn',
    expected: /"path":"\/webhooks\/[^"]+","status":429/u,
    run: async (page, stack) => {
      await newTask(page)
      await send(page, 'Home of the webhook E2E_DELIVERY:hook-home')
      await page.getByText('ACK E2E_DELIVERY:hook-home').waitFor()
      const sessionId = await taskWith(stack, 'E2E_DELIVERY:hook-home')
      const hook = await createWebhook(stack, sessionId, 'Grafana alerts')

      const firing = await deliver(stack, hook, {
        state: 'firing',
        hold: 'E2E_HOLD',
        id: 'hook-firing',
      })

      if (firing.status !== 200 || !firing.body.ok)
        throw new Error(`The first delivery was not accepted: ${JSON.stringify(firing)}`)
      await until('the agent to start the first alert', async () =>
        agentEvents(stack).includes('start E2E_DELIVERY:hook-firing'),
      )
      const resolved = await deliver(stack, hook, { state: 'resolved', id: 'hook-resolved' })
      const again = await deliver(stack, hook, {
        state: 'firing again',
        hold: 'E2E_HOLD',
        id: 'hook-again',
      })

      for (const answer of [resolved, again])
        if (answer.status !== 200 || !answer.body.ok)
          throw new Error(`A delivery was not accepted: ${JSON.stringify(answer)}`)
      // Stopped without a reply, the first alert's turn still ends (#4944): the next turn
      // carries only the later alerts, and the last one holds it so it can be stopped too.
      await stopTurn(page)
      await until('the later alerts to start', async () =>
        agentEvents(stack).includes('start E2E_DELIVERY:hook-again'),
      )
      const turns = agentLog(stack)
        .filter((entry) => entry.sessionId && entry.event === 'start')
        .map((entry) => entry.markers ?? [])
        .filter((markers) => markers.some((marker) => marker.startsWith('E2E_DELIVERY:hook-')))
      const after = turns.filter((markers) => markers.includes('E2E_DELIVERY:hook-resolved'))

      // One turn after the running one, carrying both later alerts in the order they came, and
      // not the stopped first alert: its turn ended (#4943).
      if (
        after.length !== 1 ||
        after[0]!.includes('E2E_DELIVERY:hook-firing') ||
        !after[0]!.includes('E2E_DELIVERY:hook-again') ||
        after[0]!.indexOf('E2E_DELIVERY:hook-resolved') >
          after[0]!.indexOf('E2E_DELIVERY:hook-again')
      )
        throw new Error(`The later alerts did not run together, in order: ${JSON.stringify(turns)}`)
      await stopTurn(page)
      await until('the later alerts to stop', async () =>
        agentEvents(stack).includes('cancelled E2E_DELIVERY:hook-again'),
      )

      const limited = await createWebhook(stack, sessionId, 'At most every 5 minutes', {
        minIntervalSeconds: 300,
      })
      const first = await deliver(stack, limited, {
        state: 'firing',
        hold: 'E2E_HOLD',
        id: 'hook-limited',
      })
      const soon = await deliver(stack, limited, { state: 'resolved', id: 'hook-limited-soon' })

      if (first.status !== 200 || soon.status !== 429 || soon.retryAfter !== '300')
        throw new Error(`A delivery inside the limit was not refused: ${JSON.stringify(soon)}`)
      await until('the accepted one to start', async () =>
        agentEvents(stack).includes('start E2E_DELIVERY:hook-limited'),
      )
      await stopTurn(page)
      await until('the limited delivery to stop', async () =>
        agentEvents(stack).includes('cancelled E2E_DELIVERY:hook-limited'),
      )
      const api = rest(stack, stack.token)

      for (const trigger of [hook, limited]) {
        const row = await api<Trigger>(
          'GET',
          `/agent/triggers/${trigger.id}?teamId=${stack.teamId}`,
        )

        if (row.consecutiveFailures) throw new Error('A stopped turn counted as a Trigger failure')
      }
    },
  },
  {
    name: 'a Trigger whose agent is gone pauses after five fires and says to move the Task',
    expected: /runtime_not_found|This runtime is no longer available to you/,
    run: async (page, stack) => {
      await newTask(page)
      await send(page, 'Soon without its agent E2E_DELIVERY:trigger-gone')
      await page.getByText('ACK E2E_DELIVERY:trigger-gone').waitFor()
      const sessionId = await taskWith(stack, 'E2E_DELIVERY:trigger-gone')

      inDatabase(
        stack.mongoUri,
        `const row = await db.collection('agent_conversations').findOne({ sessionId: process.argv[2] })
        await db.collection('agent_conversations').updateOne({ sessionId: process.argv[2] },
          { $set: { runtimeId: 'local_' + row.userId + '_gone-computer' } })`,
        sessionId,
      )
      const trigger = await createTrigger(
        stack,
        sessionId,
        'Gone report',
        'Report E2E_DELIVERY:gone',
      )
      const paused = await fireUntilPaused(stack, trigger)

      if (
        !paused.executionAuthorizationError?.includes('Move this conversation to another runtime')
      )
        throw new Error('The paused Trigger did not say to move the conversation')
    },
  },
]
