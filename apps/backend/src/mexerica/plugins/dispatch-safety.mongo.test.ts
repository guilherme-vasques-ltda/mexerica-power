// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { Collection } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'

import { proposeInTurn } from './auto-dispatch'
import { harness, person, proven, rule } from './auto-dispatch.fixture'
import { autoStore } from './auto-store'
import { advance } from './dispatch'
import { pluginMarkedBots } from './private-bots'
import { mongoStore, pluginConnections, pluginPlans } from './store'
import { botRequest } from './tools'

const teamId = randomUUID()
const oldKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
const database = Boolean(process.env.TEST_MONGODB_URI)

async function prepare(automatic: boolean) {
  const h = harness(teamId)
  const c = await h.connect('capy')

  if (automatic) await autoStore.setRule(h.owner, c.id, h.who.botId, rule)
  const { planId, approval } = await proposeInTurn(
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
    automatic ? { held: async () => false, onlyReads: async () => false, records: proven } : {},
  )
  const read = () => mongoStore.find(h.owner, planId)
  const run = () => advance(h.deps, h.owner, planId)
  const confirm = async () =>
    h.user({ kind: 'confirm', id: planId, revision: (await read()).revision })

  return { ...h, read, run, confirm, c, planId, approval }
}

describe.skipIf(!database)('Plugins • stopping and rule changes (MEP-1498)', () => {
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

  test('turning off a rule after the access read wins over an older access write', async () => {
    const h = harness(teamId)
    const c = await h.connect('capy')
    const { botId } = h.who

    await autoStore.setRule(h.owner, c.id, botId, rule)
    // eslint-disable-next-line @typescript-eslint/unbound-method -- forwarded below with the intercepted receiver.
    const write = Collection.prototype.updateOne
    let interleaved = false

    using lock = spyOn(Collection.prototype, 'updateOne').mockImplementation(async function (
      this: Collection,
      ...args: Parameters<typeof write>
    ) {
      if (
        !interleaved &&
        this.collectionName === pluginConnections().collectionName &&
        args[0]._id === c.id
      ) {
        interleaved = true
        await autoStore.setRule(h.owner, c.id, botId, null)
      }

      return write.apply(this, args)
    })
    const grants = { [botId]: 'approve' as const }

    await expect(mongoStore.access(h.owner, c.id, grants)).rejects.toMatchObject({
      code: 'plugin_stale',
    })
    expect(interleaved).toBe(true)
    expect(lock).toHaveBeenCalled()
    await mongoStore.access(h.owner, c.id, grants)
    expect((await mongoStore.credentials(h.owner, c.id)).connection.auto?.[botId]).toBeUndefined()
  })

  test('a stored rule is not advertised to a tool on an unsupported runtime', async () => {
    const h = harness(teamId)
    const c = await h.connect('capy')

    await autoStore.setRule(h.owner, c.id, h.who.botId, rule)
    const view = await botRequest(h.deps, h.who, 'plugin_destinations', {})

    expect(view).toEqual({
      destinations: [{ id: c.id, project: c.name, provider: 'capy', access: 'approve' }],
    })
  })

  test('turning off a rule blocks even a reserved step that has not left', async () => {
    const h = await prepare(true)

    expect(h.approval).toBe('sent_by_rule')
    await autoStore.setRule(h.owner, h.c.id, h.who.botId, null)
    await h.run()

    expect((await h.read()).steps[0]?.status).toBe('cancelled')
    expect(h.launches).toEqual([])
  })

  test('a confirmed stop blocks dependents even if the service later reports completion', async () => {
    const h = await prepare(false)

    expect(h.approval).toBe('pending')
    await h.confirm()
    await h.run()
    const view = await h.user({ kind: 'stop', id: h.planId, index: 0 })
    const stop = view.plans.find((plan) => plan.action === 'stop')!

    expect((await h.read()).steps[0]?.stopRequested).toBeUndefined()
    expect(h.stops).toEqual([])
    await h.user({ kind: 'confirm', id: stop.id, revision: stop.revision })
    await advance(h.deps, h.owner, stop.id)
    h.service.status = async (remote) => ({ ...remote, status: 'completed' })
    await h.run()
    await h.run()

    expect(h.stops).toHaveLength(1)
    expect((await h.read()).steps).toMatchObject([
      { status: 'completed', stopRequested: true },
      { status: 'cancelled' },
    ])
    expect(h.launches).toEqual(['First'])
  })

  for (const status of ['waiting', 'completed'] as const) {
    test(`spending over the cap blocks dependents when status is ${status}`, async () => {
      const h = await prepare(true)

      expect(h.approval).toBe('sent_by_rule')
      await h.run()
      h.adapter.stop = async (_, __, remote) => {
        h.stops.push(remote.id)

        return { ...remote, status }
      }
      h.spent.value = 12
      h.service.status = async (remote) => ({ ...remote, status })
      await h.run()
      expect(h.stops).toHaveLength(1)
      expect((await h.read()).steps[0]?.errorCode).toBe('spend_limit')

      h.service.status = async (remote) => ({ ...remote, status: 'completed' })
      await h.run()
      expect((await h.read()).steps[1]?.status).toBe('cancelled')
      expect(h.launches).toEqual(['First'])
    })
  }

  test('completion waits for a final spend read before releasing dependents', async () => {
    const h = await prepare(true)

    expect(h.approval).toBe('sent_by_rule')
    await h.run()
    h.spent.value = undefined
    h.service.status = async (remote) => ({ ...remote, status: 'completed' })
    await h.run()
    await h.run()
    expect((await h.read()).steps.map((step) => step.status)).toEqual(['waiting', 'queued'])
    expect(h.launches).toEqual(['First'])

    h.spent.value = 8
    await h.run()
    await h.run()
    expect(h.launches).toEqual(['First', 'Dependent'])
    expect(h.stops).toEqual([])
  })
})
