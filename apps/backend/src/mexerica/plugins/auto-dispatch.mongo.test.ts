// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'

import { proposeInTurn } from './auto-dispatch'
import { missing, operation, providers } from './contract'
import { advance } from './dispatch'
import { pluginMarkedBots } from './private-bots'
import { perform } from './routes'
import { mongoStore, pluginConnections, pluginPlans } from './store'

import type { Adapter, Provider } from './adapter'
import type { Audience, Snapshot } from './contract'
import type { Services } from './service'

const database = Boolean(process.env.TEST_MONGODB_URI)
const teamId = randomUUID()
const oldKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
const person = { turnOrigin: 'user' as const, turnHuman: true }
const rule = { maxSteps: 2, maxPerDay: 2, spendLimit: 10 }

function harness() {
  const owner = { userId: randomUUID(), teamId }
  const who: Audience = { ...owner, botId: 'bento', sessionId: 'chat' }
  const launches: string[] = []
  const stops: string[] = []
  const spent = { value: 1 as number | undefined }
  const adapter: Adapter = {
    validate() {},
    verify: async () => 'Verified',
    async launch(_, __, text, id) {
      launches.push(text)

      return { id, status: 'running' }
    },
    status: async (_, __, remote) => ({ ...remote, status: 'running' }),
    spend: async () => spent.value,
    async stop(_, __, remote) {
      stops.push(remote.id)

      return { ...remote, status: 'stopped' }
    },
  }
  const deps: Services = {
    store: mongoStore,
    adapters: Object.fromEntries(providers.map((p) => [p, adapter])) as Record<Provider, Adapter>,
    available: () => [...providers],
    identify: async (scope, id) => {
      if (!['bento', 'chat'].includes(id) || scope.userId !== owner.userId) throw missing()

      return who
    },
    notify: async () => {},
    audience: async () => 'owner',
  }
  const user = (op: unknown) => perform(deps, owner, op) as Promise<Snapshot>
  const connect = async (provider: Provider, extra: object = {}) => {
    const name = `Checkout-${randomUUID().slice(0, 8)}`
    const target = { provider, project: 'test', ...extra }
    const view = await user({
      kind: 'connect',
      name,
      target,
      token: 'fake',
      grants: { bento: 'approve' },
    })

    return view.destinations.find((d) => d.name === name)!
  }
  const ask = (project: string, destinations: string[], facts: object = person) =>
    proposeInTurn(
      deps,
      who,
      {
        project,
        steps: destinations.map((destination) => ({ destination, prompt: 'Fix', result: false })),
      },
      undefined,
      facts,
      { held: async () => false },
    )

  return { owner, deps, user, connect, ask, launches, stops, spent }
}

describe.skipIf(!database)('Plugins • send without the card (MEP-1421)', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    process.env.LINEAR_TOKEN_ENCRYPTION_KEY = 'aa'.repeat(32)
    await connectDb()
  })
  afterAll(async () => {
    if (oldKey === undefined) delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY
    else process.env.LINEAR_TOKEN_ENCRYPTION_KEY = oldKey
    await pluginConnections().deleteMany({ teamId })
    await pluginPlans().deleteMany({ teamId })
    await pluginMarkedBots().deleteMany({ teamId })
    await closeDb()
  })

  test('an existing connection keeps the card, and the server announces the feature', async () => {
    const h = harness()
    const c = await h.connect('capy')
    const view = await h.user({ kind: 'list' })

    expect(view.features).toContain('autoDispatch')
    expect(view.spendUnits).toEqual({
      capy: 'credits',
      devin: 'acu',
    })
    expect(view.destinations.find((d) => d.id === c.id)?.auto).toBeUndefined()
    expect(await h.ask(c.name, [c.id])).toMatchObject({ approval: 'pending' })
    expect(h.launches).toEqual([])
  })

  test('with the rule on, a person’s turn is sent and the receipt says so', async () => {
    const h = harness()
    const c = await h.connect('capy')
    const view = await h.user({ kind: 'autoDispatch', id: c.id, botId: 'bento', rule })

    expect(view.destinations.find((d) => d.id === c.id)?.auto).toEqual({ bento: rule })
    expect(view.destinations.find((d) => d.id === c.id)?.grants).toEqual({ bento: 'approve' })
    const sent = await h.ask(c.name, [c.id])

    expect(sent).toMatchObject({ approval: 'sent_by_rule' })
    await advance(h.deps, h.owner, sent.planId)
    expect(h.launches).toEqual(['Fix'])
    const plan = (await h.user({ kind: 'list' })).plans.find((p) => p.id === sent.planId)

    expect(plan).toMatchObject({ state: 'active', sentByRule: true })
    expect(plan?.heldBy).toBeUndefined()
  })

  test('a turn without a person, over the step cap or over the day falls to the card with the reason', async () => {
    const h = harness()
    const c = await h.connect('capy')

    await h.user({ kind: 'autoDispatch', id: c.id, botId: 'bento', rule })
    const held = async (answer: { planId: string }) =>
      (await h.user({ kind: 'list' })).plans.find((p) => p.id === answer.planId)

    expect(await held(await h.ask(c.name, [c.id], { turnOrigin: 'trigger' }))).toMatchObject({
      state: 'draft',
      heldBy: 'unattended',
    })
    expect(
      await held(
        await h.ask(c.name, [c.id], {
          ...person,
          slackThread: { teamId: 't', channelId: 'c', threadTs: '1' },
        }),
      ),
    ).toMatchObject({ heldBy: 'unattended' })
    expect(await held(await h.ask(c.name, [c.id, c.id, c.id]))).toMatchObject({ heldBy: 'steps' })
    expect((await h.ask(c.name, [c.id])).approval).toBe('sent_by_rule')
    expect((await h.ask(c.name, [c.id])).approval).toBe('sent_by_rule')
    expect(await held(await h.ask(c.name, [c.id]))).toMatchObject({
      state: 'draft',
      heldBy: 'daily',
    })
  })

  test('only a rule the service can be held to is accepted', async () => {
    const h = harness()
    const devin = await h.connect('devin')
    const capped = await h.connect('devin', { acuLimit: 3 })
    const t3 = await h.connect('t3', { endpoint: 'https://demo.t3coderelay.com/mcp' })
    const capy = await h.connect('capy')
    const set = (id: string, r: object, botId = 'bento') =>
      h.user({ kind: 'autoDispatch', id, botId, rule: r })

    await expect(set(devin.id, { maxSteps: 1, maxPerDay: 1 })).rejects.toMatchObject({
      code: 'plugin_invalid',
    })
    await expect(set(capped.id, { maxSteps: 1, maxPerDay: 1 })).resolves.toBeDefined()
    await expect(set(t3.id, rule)).rejects.toMatchObject({ code: 'plugin_invalid' })
    await expect(set(capy.id, { maxSteps: 1, maxPerDay: 1 })).rejects.toMatchObject({
      code: 'plugin_invalid',
    })
    await expect(set(capy.id, rule, 'nobody')).rejects.toMatchObject({ code: 'plugin_invalid' })
  })

  test('an older app saving access keeps the rule; taking send access away drops it', async () => {
    const h = harness()
    const c = await h.connect('capy')

    await h.user({ kind: 'autoDispatch', id: c.id, botId: 'bento', rule })
    // What an app without autoDispatch sends: the grants it knows, nothing else.
    const kept = await h.user({ kind: 'access', id: c.id, grants: { bento: 'approve' } })

    expect(kept.destinations.find((d) => d.id === c.id)?.auto).toEqual({ bento: rule })
    const dropped = await h.user({ kind: 'access', id: c.id, grants: { bento: 'status' } })

    expect(dropped.destinations.find((d) => d.id === c.id)?.auto).toBeUndefined()
    expect(
      operation.safeParse({ kind: 'access', id: c.id, grants: { bento: 'auto' } }).success,
    ).toBe(false)
  })

  test('the worker interrupts a task past its spend cap', async () => {
    const h = harness()
    const c = await h.connect('capy')

    await h.user({ kind: 'autoDispatch', id: c.id, botId: 'bento', rule })
    const sent = await h.ask(c.name, [c.id])

    await advance(h.deps, h.owner, sent.planId)
    h.spent.value = 12
    await pluginPlans().updateOne({ _id: sent.planId }, { $unset: { busyUntil: '' } })
    await advance(h.deps, h.owner, sent.planId)
    const step = (await h.user({ kind: 'list' })).plans.find((p) => p.id === sent.planId)?.steps[0]

    expect(h.stops).toHaveLength(1)
    expect(step).toMatchObject({ status: 'stopped', errorCode: 'spend_limit', spend: 12 })
  })

  test('a refused key keeps the card until it is replaced', async () => {
    const h = harness()
    const c = await h.connect('capy')

    await h.user({ kind: 'autoDispatch', id: c.id, botId: 'bento', rule })
    const first = await h.ask(c.name, [c.id])
    const plan = await mongoStore.find(h.owner, first.planId)

    await mongoStore.save(h.owner, {
      ...plan,
      steps: plan.steps.map((s) => ({
        ...s,
        status: 'failed',
        errorCode: 'reauthorization_required',
      })),
    })
    const next = await h.ask(c.name, [c.id])

    expect((await mongoStore.find(h.owner, next.planId)).heldBy).toBe('refused')
  })
})
