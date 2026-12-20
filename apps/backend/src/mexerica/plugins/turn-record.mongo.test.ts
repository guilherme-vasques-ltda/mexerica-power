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
    { complete: true, closed: true, tools: safe },
    'sent_by_rule',
  ],
  [
    'complete, closed, with another tool',
    { complete: true, closed: true, tools: [...safe, 'web_search'] },
    'pending',
  ],
  ['missing', undefined, 'pending'],
  ['incomplete', { complete: false, closed: true, tools: safe }, 'pending'],
  ['not closed yet', { complete: true, closed: false, tools: safe }, 'pending'],
  ['empty', { complete: true, closed: true, tools: [] }, 'pending'],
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

  test('no runtime keeps such a record today, so every plan keeps the card', async () => {
    const h = fixture(teamId)
    const c = await h.connect('capy')

    expect(turnRecords.runtimes).toEqual([])
    await h.user({ kind: 'autoDispatch', id: c.id, botId: 'bento', rule })
    const sent = await h.ask(c.name, [c.id], person, async () => false, turnRecords)

    expect(sent.approval).toBe('pending')
    expect((await h.plan(sent.planId))?.heldBy).toBe('unrecorded')
    expect(h.launches).toEqual([])
  })
})
