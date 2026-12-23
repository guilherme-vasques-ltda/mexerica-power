// A send whose answer was lost: it is never repeated and never read as finished.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'

import { proposeInTurn } from './auto-dispatch'
import { harness, person } from './auto-dispatch.fixture'
import { day } from './contract'
import { advance } from './dispatch'
import { pluginMarkedBots } from './private-bots'
import { mongoStore, pluginConnections, pluginPlans } from './store'

import type { Remote } from './adapter'

const teamId = randomUUID()
const oldKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
const database = Boolean(process.env.TEST_MONGODB_URI)
const lost: Remote = { id: 'svc-1', status: 'unknown' }

async function sent(launch: () => Promise<Remote>) {
  const h = harness(teamId)
  const { adapter } = h
  const notices: string[] = []
  let instructions = 0

  h.deps.notify = async (_who, _id, text) => {
    notices.push(text)
  }
  adapter.followUp = async (_target, _token, remote) => {
    instructions += 1

    return { ...remote, status: 'unknown' }
  }
  const c = await h.connect('capy')
  const seen = { launches: 0, reads: 0, status: 'unknown' as Remote['status'] }

  adapter.launch = async () => {
    seen.launches += 1

    return launch()
  }
  adapter.status = async (_target, _token, remote) => {
    seen.reads += 1

    return { ...remote, status: seen.status }
  }
  const { planId } = await proposeInTurn(
    h.deps,
    h.who,
    {
      project: c.name,
      steps: [
        { destination: c.id, result: false, prompt: 'First' },
        { destination: c.id, result: false, prompt: 'Dependent', after: 0 },
      ],
    },
    undefined,
    person,
    {},
  )
  const read = () => mongoStore.find(h.owner, planId)
  const shown = async () =>
    (await h.user({ kind: 'list' })).plans.find((plan) => plan.id === planId)!
  const run = () => advance(h.deps, h.owner, planId)

  await h.user({ kind: 'confirm', id: planId, revision: (await read()).revision })
  await run()

  return { ...h, notices, instructions: () => instructions, seen, planId, read, shown, run }
}

describe.skipIf(!database)('Plugins • sends nobody confirmed (MEP-1482)', () => {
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

  test('with the service’s own number it is read until it answers, and what depends on it waits', async () => {
    const h = await sent(async () => lost)

    expect(await h.read()).toMatchObject({
      state: 'active',
      steps: [{ status: 'unknown' }, { status: 'queued' }],
    })
    expect((await h.shown()).steps[0]?.ask).toBeUndefined()
    await h.run()
    expect((await h.read()).state).toBe('active')
    h.seen.status = 'running'
    await h.run()
    expect((await h.read()).steps[0]).toMatchObject({ status: 'running' })
    expect((await h.read()).steps[0]?.error).toBeUndefined()
    expect(h.seen).toMatchObject({ launches: 1, reads: 2 })
  })

  test('without one it becomes a question, and the person’s answer closes it', async () => {
    const h = await sent(async () => {
      throw new Error('socket closed')
    })

    await h.run()
    expect(await h.read()).toMatchObject({
      state: 'closed',
      steps: [{ status: 'unknown' }, { status: 'cancelled' }],
    })
    expect((await h.shown()).steps[0]?.ask).toBe(true)
    expect(h.notices.at(-1)).toContain('pergunte ao dono')
    await h.user({ kind: 'checked', id: h.planId, index: 0 })
    expect((await h.shown()).steps[0]?.ask).toBeUndefined()
    await expect(h.user({ kind: 'checked', id: h.planId, index: 1 })).rejects.toThrow()
    await h.run()
    expect(h.seen).toMatchObject({ launches: 1, reads: 0 })
  })

  test('the number this server gave the send is not the service’s', async () => {
    const h = await sent(async () => lost)
    const plan = await h.read()

    plan.steps[0]!.remote = { id: `${plan.id}-0`, status: 'unknown' }
    await mongoStore.save(h.owner, plan)
    await h.run()
    await h.run()
    expect((await h.read()).state).toBe('closed')
    expect((await h.shown()).steps[0]?.ask).toBe(true)
    expect(h.seen.reads).toBe(0)
  })

  test('after a day it stops being read and asks', async () => {
    const h = await sent(async () => lost)
    const plan = await h.read()

    plan.approvedAt = Date.now() - day
    await mongoStore.save(h.owner, plan)
    await h.run()
    expect((await h.read()).state).toBe('closed')
    expect((await h.shown()).steps[0]?.ask).toBe(true)
  })

  test('a lost instruction is never read as done from the task it was meant for', async () => {
    const h = await sent(async () => ({ id: 'svc-1', status: 'running' }))

    h.seen.status = 'completed'
    const drafts = await h.user({
      kind: 'followUp',
      id: h.planId,
      index: 0,
      prompt: 'More',
      result: false,
    })
    const follow = drafts.plans.find((plan) => plan.action === 'followUp')!

    await h.user({ kind: 'confirm', id: follow.id, revision: follow.revision })
    await advance(h.deps, h.owner, follow.id)
    await advance(h.deps, h.owner, follow.id)
    const [step] = (await h.user({ kind: 'list' })).plans.find((p) => p.id === follow.id)!.steps

    expect(step).toMatchObject({ status: 'unknown', ask: true })
    expect(step).not.toHaveProperty('unconfirmed')
    expect(h.instructions()).toBe(1)
  })
})
