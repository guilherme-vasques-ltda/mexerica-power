// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The spending watch stops a Capy task through the real adapter, over a simulated service (MEP-1421).
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'

import { proposeInTurn } from './auto-dispatch'
import { harness as fixture, person, proven } from './auto-dispatch.fixture'
import { advance } from './dispatch'
import { pluginMarkedBots } from './private-bots'
import { createRestAdapters } from './rest'
import { pluginConnections, pluginPlans, pluginReads } from './store'

import type { RestTransport } from './rest'

const database = Boolean(process.env.TEST_MONGODB_URI)
const teamId = randomUUID()
const oldKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
const oldConfigKey = config.byos.linear.encryptionKey
const rule = { maxSteps: 1, maxPerDay: 5, spendLimit: 10 }
const again = (id: string) => pluginPlans().updateOne({ _id: id }, { $unset: { busyUntil: '' } })

/** Capy over a simulated transport: `thread` answers the conversation read; every other read is refused. */
function capy(thread: () => Response) {
  const interrupts: string[] = []
  const transport: RestTransport = async (url, init) => {
    const path = new URL(url).pathname.replace('/api/v1', '')

    if (init.method === 'POST' && path === '/threads')
      return Response.json({ id: 'thread-1', projectId: 'test', status: 'working' })
    if (init.method === 'POST' && path === '/threads/thread-1/interrupt') {
      interrupts.push(path)

      return Response.json({ id: 'thread-1', deduped: false })
    }
    if (path === '/threads/thread-1') return thread()

    return new Response(null, { status: 403 })
  }

  return { adapter: createRestAdapters(transport).capy, interrupts }
}

async function sendWith(thread: () => Response) {
  const h = fixture(teamId)
  const c = await h.connect('capy')
  const service = capy(thread)

  await h.user({ kind: 'autoDispatch', id: c.id, botId: 'bento', rule })
  h.deps.adapters.capy = service.adapter
  const sent = await proposeInTurn(
    h.deps,
    h.who,
    { project: c.name, steps: [{ destination: c.id, prompt: 'Fix', result: true }] },
    undefined,
    person,
    { held: async () => false, onlyReads: async () => false, records: proven },
  )

  expect(sent.approval).toBe('sent_by_rule')
  await advance(h.deps, h.owner, sent.planId)
  const pass = async () => {
    await again(sent.planId)
    await advance(h.deps, h.owner, sent.planId)

    return (await h.plan(sent.planId))?.steps[0]
  }

  return { pass, interrupts: service.interrupts }
}

describe.skipIf(!database)('Plugins • spending watch over a Capy task', () => {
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

  test('a summary the service refuses never keeps spending from being read and the task stopped', async () => {
    const run = await sendWith(() =>
      Response.json({
        id: 'thread-1',
        projectId: 'test',
        status: 'working',
        usage: { totalCredits: 12 },
      }),
    )

    expect(await run.pass()).toMatchObject({ errorCode: 'spend_limit' })
    expect(run.interrupts).toHaveLength(1)
  })

  test('after three reads without spending, the interruption goes without that same read', async () => {
    const run = await sendWith(() => new Response(null, { status: 503 }))

    await run.pass()
    await run.pass()
    expect(run.interrupts).toHaveLength(0)
    expect(await run.pass()).toMatchObject({ errorCode: 'spend_unread' })
    expect(run.interrupts).toHaveLength(1)
  })
})
