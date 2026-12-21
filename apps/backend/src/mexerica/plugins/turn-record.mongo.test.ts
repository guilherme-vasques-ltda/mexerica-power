// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'

import { harness as fixture, person, recorded, rule } from './auto-dispatch.fixture'
import { advance } from './dispatch'
import { pluginMarkedBots } from './private-bots'
import { pluginConnections, pluginPlans } from './store'
import { turnRecords } from './turn-record'

import type { TurnRecord } from './turn-record'

const database = Boolean(process.env.TEST_MONGODB_URI)
const teamId = randomUUID()
const oldKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
const safe = ['plugin_destinations', 'plugin_status', 'plugin_propose']

/** Declared synthetic states of the turn's record, and what the plan must do under each. */
const states: [string, TurnRecord | undefined, 'sent_by_rule' | 'pending'][] = [
  [
    "complete, closed, only the plan's tools",
    { runtime: 'synthetic', complete: true, closed: true, tools: safe },
    'sent_by_rule',
  ],
  [
    'complete, closed, with another tool',
    { runtime: 'synthetic', complete: true, closed: true, tools: [...safe, 'web_search'] },
    'pending',
  ],
  ['missing', undefined, 'pending'],
  ['incomplete', { runtime: 'synthetic', complete: false, closed: true, tools: safe }, 'pending'],
  [
    'not closed yet',
    { runtime: 'synthetic', complete: true, closed: false, tools: safe },
    'pending',
  ],
  ['empty', { runtime: 'synthetic', complete: true, closed: true, tools: [] }, 'pending'],
]

describe.skipIf(!database)('Plugins • the turn record decides the card (MEP-1421)', () => {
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

  for (const [name, record, approval] of states)
    test(`record ${name}: ${approval === 'pending' ? 'card' : 'no card'}`, async () => {
      const h = fixture(teamId)
      const c = await h.connect('capy')

      await h.user({ kind: 'autoDispatch', id: c.id, botId: 'bento', rule })
      const sent = await h.ask(c.name, [c.id], person, async () => false, recorded(record))

      expect(sent.approval).toBe(approval)
      if (approval === 'pending') {
        expect((await h.plan(sent.planId))?.heldBy).toBe('unrecorded')
        expect(h.launches).toEqual([])
      } else {
        await advance(h.deps, h.owner, sent.planId)
        expect(h.launches).toEqual(['Fix'])
      }
    })

  test("a full record of only the plan's tools counts only from a declared runtime", async () => {
    const h = fixture(teamId)
    const c = await h.connect('capy')
    const record: TurnRecord = { runtime: 'synthetic', complete: true, closed: true, tools: safe }

    await h.user({ kind: 'autoDispatch', id: c.id, botId: 'bento', rule })
    const undeclared = await h.ask(c.name, [c.id], person, async () => false, recorded(record, []))
    const other = await h.ask(
      c.name,
      [c.id],
      person,
      async () => false,
      recorded(record, ['another-runtime']),
    )

    expect(undeclared.approval).toBe('pending')
    expect(other.approval).toBe('pending')
    expect((await h.plan(undeclared.planId))?.heldBy).toBe('unrecorded')
    expect((await h.plan(other.planId))?.heldBy).toBe('unrecorded')
    expect(h.launches).toEqual([])

    const declared = await h.ask(c.name, [c.id], person, async () => false, recorded(record))

    expect(declared.approval).toBe('sent_by_rule')
    await advance(h.deps, h.owner, declared.planId)
    expect(h.launches).toEqual(['Fix'])
  })

  test('declaring a runtime is not evidence for a plan drafted without a record', async () => {
    const h = fixture(teamId)
    const c = await h.connect('capy')

    const records = turnRecords((scope, id) => h.deps.store.find(scope, id))

    expect(records.runtimes).toEqual(['mexerica-engine@1'])
    await h.user({ kind: 'autoDispatch', id: c.id, botId: 'bento', rule })
    const sent = await h.ask(c.name, [c.id], person, async () => false, records)

    expect(sent.approval).toBe('pending')
    expect((await h.plan(sent.planId))?.heldBy).toBe('unrecorded')
    expect(h.launches).toEqual([])
  })
})
