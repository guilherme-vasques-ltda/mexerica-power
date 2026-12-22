import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'

import { harness as fixture } from '../auto-dispatch.fixture'
import { advance } from '../dispatch'
import { pluginMarkedBots } from '../private-bots'
import { perform } from '../routes'
import { pluginConnections, pluginPlans } from '../store'
import { botRequest } from '../tools'

import { createOverlay } from './delegation-overlay'
import { COLLECTION, pluginStore } from './store'

import type { Provider } from '../adapter'
import type { PluginStore } from './store'

const database = Boolean(process.env.TEST_MONGODB_URI)
const teams: string[] = []
const oldKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
const live = createOverlay({ enabled: () => true, store: pluginStore })

function setup() {
  const teamId = randomUUID()

  teams.push(teamId)
  const h = fixture(teamId)
  const notices: string[] = []

  h.deps.notify = async (_, __, text) => {
    notices.push(text)
  }
  const suspend = (subjectKind: 'team' | 'user' | 'bot', provider: Provider = 'capy') =>
    pluginStore.create({
      teamId,
      pluginId: `mexerica.${provider}`,
      instanceId: 'default',
      subjectKind,
      subjectId: { team: teamId, user: h.owner.userId, bot: 'bento' }[subjectKind],
      declaration: { version: '1.0.0', fingerprint: 'x' },
    })
  const list = () => h.user({ kind: 'list', sessionId: 'chat' })
  const draft = async (project: string, ...steps: { destination: string; after?: number }[]) =>
    (
      (await botRequest(h.deps, h.who, 'plugin_propose', {
        project,
        steps: steps.map((s) => ({ prompt: 'Fix', result: false, ...s })),
      })) as { planId: string }
    ).planId
  const confirm = async (id: string) => {
    const found = (await list()).plans.find((p) => p.id === id)!

    return h.user({ kind: 'confirm', id, revision: found.revision })
  }
  const run = (id: string) => advance(h.deps, h.owner, id)
  const statuses = async (id: string) =>
    (await list()).plans.find((p) => p.id === id)?.steps.map((s) => s.status)

  return { ...h, notices, suspend, list, draft, confirm, run, statuses }
}

describe.skipIf(!database)('Plugins • delegation overlay using isolated MongoDB', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    process.env.LINEAR_TOKEN_ENCRYPTION_KEY = 'aa'.repeat(32)
    await connectDb()
  })
  afterAll(async () => {
    if (oldKey === undefined) delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY
    else process.env.LINEAR_TOKEN_ENCRYPTION_KEY = oldKey
    for (const teamId of teams) {
      await pluginConnections().deleteMany({ teamId })
      await pluginPlans().deleteMany({ teamId })
      await pluginMarkedBots().deleteMany({ teamId })
      await db().collection(COLLECTION).deleteMany({ teamId })
    }
    await closeDb()
  })

  test('without any overlay record every decision matches the overlay being absent', async () => {
    const views = []

    for (const withOverlay of [false, true]) {
      const h = setup()

      if (withOverlay) h.deps.overlay = live
      const c = await h.connect('capy')
      const before = await h.list()
      const id = await h.draft(c.name, { destination: c.id })

      await h.confirm(id)
      await h.run(id)
      views.push({
        providers: before.providers,
        services: before.services,
        grants: before.destinations.map((d) => d.grants),
        launches: h.launches.length,
        status: await h.statuses(id),
      })
    }
    expect(views[1]).toEqual(views[0]!)
    expect(views[1]!.launches).toBe(1)
  })

  test.each(['team', 'user', 'bot'] as const)(
    'a suspended %s stops dispatch, offers, reads, connecting and delivery',
    async (kind) => {
      const h = setup()

      h.deps.overlay = live
      const c = await h.connect('capy')
      const id = await h.draft(c.name, { destination: c.id })

      await h.confirm(id)
      await h.suspend(kind)
      await h.run(id)
      expect(h.launches).toEqual([])
      expect(await h.statuses(id)).toEqual(['cancelled'])
      expect(h.notices).toEqual([])
      expect((await h.list()).services).not.toContain('capy')
      await expect(botRequest(h.deps, h.who, 'plugin_destinations', {})).rejects.toBeDefined()
      await expect(
        botRequest(h.deps, h.who, 'plugin_propose', {
          project: c.name,
          steps: [{ destination: c.id, prompt: 'Fix', result: false }],
        }),
      ).rejects.toBeDefined()
      if (kind !== 'bot') await expect(h.connect('capy', {})).rejects.toBeDefined()
    },
  )

  test('an old app on the old route is refused, and nothing is deleted', async () => {
    const h = setup()

    h.deps.overlay = live
    const c = await h.connect('capy')

    await h.suspend('team')
    await expect(
      perform(h.deps, h.owner, {
        kind: 'connect',
        name: 'Old client',
        target: { provider: 'capy', project: 'x' },
        token: 'fake',
        grants: { bento: 'approve' },
      }),
    ).rejects.toBeDefined()
    h.deps.overlay = undefined
    expect((await h.list()).destinations.map((d) => d.id)).toContain(c.id)
  })

  test('a blocked step never starts the steps that wait for it', async () => {
    const h = setup()

    h.deps.overlay = live
    const connectAs = async (provider: string) => {
      const view = await h.user({
        kind: 'connect',
        name: 'Shared',
        target: { provider, project: 'test' },
        token: 'fake',
        grants: { bento: 'approve' },
      })

      return view.destinations.find((d) => d.target.provider === provider)!
    }
    const first = await connectAs('capy')
    const second = await connectAs('devin')
    const id = await h.draft(
      first.name,
      { destination: first.id },
      { destination: second.id, after: 0 },
    )

    await h.confirm(id)
    await h.suspend('bot', 'capy')
    await h.run(id)
    await h.run(id)
    expect(h.launches).toEqual([])
    expect(await h.statuses(id)).toEqual(['cancelled', 'cancelled'])
  })

  test('a suspension after the send cuts off later reads and delivery', async () => {
    const h = setup()

    h.deps.overlay = live
    const c = await h.connect('capy')
    const id = await h.draft(c.name, { destination: c.id })

    await h.confirm(id)
    await h.run(id)
    expect(h.launches).toHaveLength(1)
    await h.suspend('user')
    await h.run(id)
    expect(h.launches).toHaveLength(1)
    await expect(
      botRequest(h.deps, h.who, 'plugin_result', { planId: id, index: 0 }),
    ).rejects.toBeDefined()
    expect(h.notices).toEqual([])
  })

  test('the send-by-rule path stops at the overlay too', async () => {
    const h = setup()

    h.deps.overlay = live
    const c = await h.connect('capy')

    await h.suspend('bot')
    await expect(h.ask(c.name, [c.id])).rejects.toBeDefined()
    expect(h.launches).toEqual([])
  })

  test('a failure reading the overlay takes the service away', async () => {
    const broken: PluginStore = {
      get: async () => {
        throw new Error('db down')
      },
    }
    const h = setup()
    const c = await h.connect('capy')

    h.deps.overlay = createOverlay({ enabled: () => true, store: broken })
    expect((await h.list()).destinations).toEqual([])
    expect((await h.list()).services).toEqual([])
    expect(c.id).toBeTruthy()
  })

  test('with the flag off the overlay reads nothing', async () => {
    let reads = 0
    const counting: PluginStore = {
      get: async (key) => {
        reads += 1

        return pluginStore.get(key)
      },
    }
    const h = setup()

    h.deps.overlay = createOverlay({ enabled: () => false, store: counting })
    const c = await h.connect('capy')
    const id = await h.draft(c.name, { destination: c.id })

    await h.confirm(id)
    await h.run(id)
    await h.list()
    expect(h.launches).toHaveLength(1)
    expect(reads).toBe(0)
  })
})
