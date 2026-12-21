// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The limits of the rule that sends without the card hold under load and over time (MEP-1421).
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, setSystemTime, test } from 'bun:test'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'

import { Rejected } from './adapter'
import { proposeInTurn } from './auto-dispatch'
import { harness as fixture, person, proven } from './auto-dispatch.fixture'
import { autoStore } from './auto-store'
import { day } from './contract'
import { advance } from './dispatch'
import { pluginMarkedBots } from './private-bots'
import { mongoStore, pluginConnections, pluginPlans, pluginReads } from './store'
import { guardProjectReads } from './turn-guard'

const database = Boolean(process.env.TEST_MONGODB_URI)
const teamId = randomUUID()
const oldKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
const oldConfigKey = config.byos.linear.encryptionKey
const harness = () => fixture(teamId)
const rule = { maxSteps: 6, maxPerDay: 1, spendLimit: 10 }
const again = (id: string) => pluginPlans().updateOne({ _id: id }, { $unset: { busyUntil: '' } })

describe.skipIf(!database)('Plugins • limits of the send-without-the-card rule', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    process.env.LINEAR_TOKEN_ENCRYPTION_KEY = 'aa'.repeat(32)
    config.byos.linear.encryptionKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
    await connectDb()
  })
  afterAll(async () => {
    if (oldKey === undefined) delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY
    else process.env.LINEAR_TOKEN_ENCRYPTION_KEY = oldKey
    config.byos.linear.encryptionKey = oldConfigKey
    await pluginConnections().deleteMany({ teamId })
    await pluginPlans().deleteMany({ teamId })
    await pluginReads().deleteMany({ teamId })
    await pluginMarkedBots().deleteMany({ teamId })
    await closeDb()
  })

  test('the day counts each step of a plan', async () => {
    const h = harness()
    const c = await h.connect('capy')

    await h.user({ kind: 'autoDispatch', id: c.id, botId: 'bento', rule })
    expect((await h.plan((await h.ask(c.name, [c.id, c.id])).planId))?.heldBy).toBe('daily')
  })

  test('two plans proposed at once never pass the day limit', async () => {
    const h = harness()
    const c = await h.connect('capy')

    await h.user({ kind: 'autoDispatch', id: c.id, botId: 'bento', rule })
    // Both read what was sent before either one saves: the worst order two replicas can take.
    let arrived = 0
    let open = () => {}
    const gate = new Promise<void>((resolve) => {
      open = resolve
    })
    const store = {
      ...autoStore,
      async sentSince(...args: Parameters<typeof autoStore.sentSince>) {
        const sent = await autoStore.sentSince(...args)

        if (++arrived === 2) open()
        await gate

        return sent
      },
    }
    const ask = () =>
      proposeInTurn(
        h.deps,
        h.who,
        { project: c.name, steps: [{ destination: c.id, prompt: 'Fix', result: false }] },
        undefined,
        person,
        { held: async () => false, onlyReads: async () => false, store, records: proven },
      )
    const both = await Promise.all([ask(), ask()])

    expect(both.filter((a) => a.approval === 'sent_by_rule')).toHaveLength(1)
    expect(
      await pluginPlans().countDocuments({ teamId, userId: h.owner.userId, state: 'active' }),
    ).toBe(1)
  })

  test('the day counts from when a step really left, not from its approval', async () => {
    const h = harness()
    const c = await h.connect('capy')
    const start = Date.now()

    await h.user({ kind: 'autoDispatch', id: c.id, botId: 'bento', rule })
    try {
      setSystemTime(new Date(start))
      const first = await h.ask(c.name, [c.id])

      setSystemTime(new Date(start + day - 30_000))
      await advance(h.deps, h.owner, first.planId)
      expect(h.launches).toHaveLength(1)
      // 61 seconds after that send, the limit of one a day still holds.
      setSystemTime(new Date(start + day + 31_000))
      const second = await h.ask(c.name, [c.id])

      await advance(h.deps, h.owner, second.planId)
      expect(second.approval).toBe('pending')
      expect(await h.plan(second.planId)).toMatchObject({ heldBy: 'daily' })
      expect(h.launches).toHaveLength(1)
    } finally {
      setSystemTime()
    }
  })

  test('spending is read and the task stopped even when its status cannot be read', async () => {
    const h = harness()
    const c = await h.connect('capy')

    await h.user({ kind: 'autoDispatch', id: c.id, botId: 'bento', rule })
    const sent = await h.ask(c.name, [c.id])

    await advance(h.deps, h.owner, sent.planId)
    const row = await pluginPlans().findOne({ _id: sent.planId })

    expect(row!.dueAt!.getTime() - Date.now()).toBeLessThanOrEqual(5_000)
    h.service.status = async () => {
      throw new Error('summary unavailable')
    }
    h.spent.value = 12
    await again(sent.planId)
    await advance(h.deps, h.owner, sent.planId)
    expect(h.stops).toHaveLength(1)
    expect((await h.plan(sent.planId))?.steps[0]).toMatchObject({
      status: 'stopped',
      errorCode: 'spend_limit',
    })
  })

  test('taking the Bot’s access away keeps watching a task already sent', async () => {
    const h = harness()
    const c = await h.connect('capy')

    await h.user({ kind: 'autoDispatch', id: c.id, botId: 'bento', rule })
    const sent = await h.ask(c.name, [c.id])

    await advance(h.deps, h.owner, sent.planId)
    await h.user({ kind: 'access', id: c.id, grants: {} })
    h.spent.value = 12
    await again(sent.planId)
    await advance(h.deps, h.owner, sent.planId)
    expect(h.stops).toHaveLength(1)
    expect((await h.plan(sent.planId))?.steps[0]).toMatchObject({ status: 'stopped' })
  })

  test('a rule is only taken where the service can read spending and stop the task', async () => {
    const h = harness()
    const c = await h.connect('capy')

    delete h.adapter.spend
    await expect(
      h.user({ kind: 'autoDispatch', id: c.id, botId: 'bento', rule }),
    ).rejects.toMatchObject({ code: 'plugin_invalid' })
  })

  test('a turn that read text it cannot trust keeps the card with the reason', async () => {
    const h = harness()
    const c = await h.connect('capy')

    await h.user({ kind: 'autoDispatch', id: c.id, botId: 'bento', rule })
    const read = await h.ask(c.name, [c.id], person, async () => true)

    expect(await h.plan(read.planId)).toMatchObject({ state: 'draft', heldBy: 'untrusted' })
    const turnKey = `turn-${randomUUID()}`
    const [guarded] = guardProjectReads(
      [
        {
          definitions: [],
          handlers: () => ({ read_conversation: async () => ({ content: [] }) }),
        } as never,
      ],
      { ...h.owner, sessionId: 'chat', turnKey } as never,
    )

    await guarded!.handlers({} as never).read_conversation!({})
    const after = await proposeInTurn(
      h.deps,
      h.who,
      { project: c.name, steps: [{ destination: c.id, prompt: 'Fix', result: false }] },
      turnKey,
      { ...person, turnKey },
      { held: async () => false, onlyReads: async () => false, records: proven },
    )

    expect(await h.plan(after.planId)).toMatchObject({ heldBy: 'untrusted' })
    expect(h.launches).toEqual([])
  })

  test('a refused key is kept on the connection, past any list of plans, until it is replaced', async () => {
    const h = harness()
    const c = await h.connect('capy')

    await h.user({
      kind: 'autoDispatch',
      id: c.id,
      botId: 'bento',
      rule: { ...rule, maxPerDay: 5 },
    })
    const sent = await h.ask(c.name, [c.id])

    await advance(h.deps, h.owner, sent.planId)
    h.service.status = async () => {
      throw new Rejected('denied', 401)
    }
    await again(sent.planId)
    await advance(h.deps, h.owner, sent.planId)
    await pluginPlans().deleteOne({ _id: sent.planId })
    expect((await h.plan((await h.ask(c.name, [c.id])).planId))?.heldBy).toBe('refused')
    const { connection } = await mongoStore.credentials(h.owner, c.id)

    await mongoStore.reauthorize(h.owner, connection, 'fake-2')
    expect((await h.ask(c.name, [c.id])).approval).toBe('sent_by_rule')
  })
})
