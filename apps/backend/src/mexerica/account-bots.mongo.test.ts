import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { createBot } from '@/lib/agent/bots'
import { agentConversations, claimBotAvatar, setConversationAvatar } from '@/lib/agent/db'
import { closeDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'

import { MAX_ACCOUNT_BOTS, openAccountsToNewBot } from './account-bots'
import { botsToConfirm } from './connection-bot-access'
import { fakeProvider } from './official-mcp/provider.fixture'
import { OFFICIAL_MCP_PROVIDERS } from './official-mcp/providers'
import { createOfficialMcpRoutes } from './official-mcp/routes'
import {
  officialMcpClients,
  officialMcpConnections,
  officialMcpPending,
} from './official-mcp/store'
import { fakeOtto } from './otto/otto.fixture'
import { createOttoRoutes } from './otto/routes'
import { ottoConnections } from './otto/store'
import {
  initiator,
  open,
  otherId,
  reset,
  restore,
  seedTeam,
  teamId,
  userId,
} from './todoist/harness.fixture'
import { createTodoistRoutes } from './todoist/routes'
import { todoistConnections, todoistPending } from './todoist/store'

import type { FakeTodoist } from './todoist/todoist.fixture'

const helium = OFFICIAL_MCP_PROVIDERS.helium10
const settings = config.mexericaOfficialMcp
const KEYS = { otk_test_ana_0000000000: 'acct-ana', otk_test_loja_000000000: 'acct-loja' }
const ottoKey = process.env.MEXERICA_OTTO_ENCRYPTION_KEY
const PERSON = { sessionId: 'session' }
const EVERY_ACTION = ['read', 'create', 'edit', 'delete']

let provider: ReturnType<typeof fakeProvider>
let otto: ReturnType<typeof fakeOtto>
let todoist: FakeTodoist

async function call(
  path: string,
  body?: object,
  method = body ? 'POST' : 'GET',
  caller: object = PERSON,
) {
  const app = new Hono()

  app.onError(errorHandler as never)
  app.use('*', async (c, next) => {
    for (const [key, value] of Object.entries({ userId, teamId, ...caller }))
      c.set(key as never, value as never)
    await next()
  })
  const official = createOfficialMcpRoutes({
    fetch: ((url: string, init: never) => provider.fetch(url, init)) as never,
  })
  const tasks = createTodoistRoutes({ fetch: todoist.fetch })

  app.route('/official', official.team as never)
  app.route('/back/official', official.callback)
  app.route('/otto', createOttoRoutes({ fetch: otto.fetch }) as never)
  app.route('/todoist', tasks.team as never)
  app.route('/back/todoist', tasks.callback)

  return app.request(path, {
    method,
    ...(body && {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  })
}

/** The app's part after the browser comes back with a state and a code. */
async function returned(path: string) {
  const link = /location\.href = "([^"]+)"/u.exec(await (await call(path)).text())?.[1] ?? ''
  const query = new URL(link).searchParams

  return { state: query.get('state'), code: query.get('code'), initiator }
}

type Kept = { bots: string[]; newBots: boolean }
type Service = {
  /** Asks for a new account; nothing is opened at the service when it is refused. */
  start: (bots?: object, caller?: object) => Promise<Response>
  /** Goes through the rest of the sign-in after `start` was taken. */
  finish: (started: Response) => Promise<void>
  account: () => Promise<Kept | null>
  setNewBots: (body: object, caller?: object) => Promise<Response>
  /** Turns one Bot on, from the account's page. */
  allow: (botId: string) => Promise<Response>
}

const todoistAccount = () => todoist.addAccount('ana')
let person: ReturnType<typeof todoistAccount>

const SERVICES: Record<string, Service> = {
  'an official connector': {
    start: (bots, caller) =>
      call(
        '/official/helium10/start',
        { initiator, acceptBroad: true, add: true, ...(bots && { bots }) },
        'POST',
        caller,
      ),
    finish: async (started) => {
      const { authorizeUrl } = (await started.json()) as { authorizeUrl: string }
      const back = new URLSearchParams(provider.approve(authorizeUrl) as Record<string, string>)
      const done = await call(
        '/official/helium10/complete',
        await returned(`/back/official/callback/helium10?${back.toString()}`),
      )

      expect(done.status).toBe(200)
    },
    account: async () => {
      const [row] = await officialMcpConnections()
        .find({ teamId })
        .sort({ createdAt: -1 })
        .toArray()

      return row ? { bots: row.botIds, newBots: row.newBots === true } : null
    },
    setNewBots: async (body, caller) => {
      const [row] = await officialMcpConnections().find({ teamId }).toArray()

      return call(
        `/official/helium10/connections/${row!._id.toHexString()}/new-bots`,
        body,
        'PUT',
        caller,
      )
    },
    allow: async (botId) => {
      const [row] = await officialMcpConnections().find({ teamId }).toArray()
      const path = `/official/helium10/connections/${row!._id.toHexString()}/bots/${botId}`

      return call(path, undefined, 'PUT')
    },
  },
  Otto: {
    start: (bots, caller) =>
      call(
        '/otto/accounts',
        { key: 'otk_test_ana_0000000000', ...(bots && { bots }) },
        'POST',
        caller,
      ),
    finish: () => Promise.resolve(),
    account: async () => {
      const row = await ottoConnections().findOne({ teamId })

      return row ? { bots: row.botIds, newBots: row.newBots === true } : null
    },
    setNewBots: async (body, caller) => {
      const row = await ottoConnections().findOne({ teamId })

      return call(`/otto/accounts/${row!._id.toHexString()}/new-bots`, body, 'PUT', caller)
    },
    allow: async (botId) => {
      const row = await ottoConnections().findOne({ teamId })

      return call(`/otto/accounts/${row!._id.toHexString()}/bots/${botId}`, undefined, 'PUT')
    },
  },
  Todoist: {
    start: (bots, caller) =>
      call('/todoist/start', { purpose: 'bots', initiator, ...(bots && { bots }) }, 'POST', caller),
    finish: async (started) => {
      const { authorizeUrl } = (await started.json()) as { authorizeUrl: string }
      const back = todoist.approve(authorizeUrl, person, false)
      const query = new URLSearchParams(back)
      const done = await call(
        '/todoist/complete',
        await returned(`/back/todoist/oauth/callback?${query.toString()}`),
      )

      expect(done.status).toBe(200)
    },
    account: async () => {
      const row = await todoistConnections().findOne({ teamId, purpose: 'bots' })

      return row
        ? { bots: row.bots.map(({ botId }) => botId), newBots: row.newBots === true }
        : null
    },
    setNewBots: (body, caller) => call('/todoist/new-bots', body, 'PUT', caller),
    allow: (botId) => call(`/todoist/bots/${botId}`, { effects: ['read'] }, 'PUT'),
  },
}

const newBot = (title: string, madeByOwner = true, user = userId) =>
  createBot(user, teamId, false, {
    title,
    source: { via: 'app' },
    credentialAccess: null,
    agentRuntime: 'claude-code',
    ...(madeByOwner ? { madeByOwner: true } : {}),
  } as never).then(({ sessionId }) => sessionId)

/** A project's own Bot, even were it marked as made by its owner. */
const projectBot = async (project: string) => {
  const { sessionId } = await createBot(userId, teamId, false, {
    title: 'Pomar',
    source: { via: 'app' },
    credentialAccess: null,
    agentRuntime: 'claude-code',
    projectBotOf: project,
    madeByOwner: true,
  } as never)

  return sessionId
}

/** All, as the app sends it after its owner read the list and left these on. */
async function all(off: string[] = []) {
  const { version, bots } = await botsToConfirm({ teamId, ownerId: userId })

  return {
    mode: 'all',
    botIds: bots.map(({ sessionId }) => sessionId).filter((id) => !off.includes(id)),
    listVersion: version,
    confirmAllActions: true,
  }
}

const pending = async () =>
  (await officialMcpPending().countDocuments({ teamId })) +
  (await todoistPending().countDocuments({ teamId })) +
  otto.calls.length

describe.skipIf(!process.env.TEST_MONGODB_URI)('which Bots use a new account', () => {
  let ana: string
  let bia: string
  let other: string

  beforeAll(() => open(process.env.TEST_MONGODB_URI))

  afterAll(async () => {
    config.mexericaOfficialMcp = settings
    if (ottoKey === undefined) delete process.env.MEXERICA_OTTO_ENCRYPTION_KEY
    else process.env.MEXERICA_OTTO_ENCRYPTION_KEY = ottoKey
    restore()
    await agentConversations().deleteMany({ teamId })
    await closeDb()
  })

  beforeEach(async () => {
    todoist = await reset()
    person = todoistAccount()
    provider = fakeProvider(helium)
    otto = fakeOtto({ keys: KEYS })
    process.env.MEXERICA_OTTO_ENCRYPTION_KEY = '11'.repeat(32)
    config.mexericaOfficialMcp = {
      ...settings,
      enabled: true,
      providers: ['helium10'],
      encryptionKey: '11'.repeat(32),
      encryptionKeyPrevious: undefined,
      encryptionKeyId: 'test',
    }
    await Promise.all([
      officialMcpConnections().deleteMany({ teamId }),
      officialMcpPending().deleteMany({ teamId }),
      officialMcpClients().deleteMany({ provider: 'helium10' }),
      ottoConnections().deleteMany({ teamId }),
      agentConversations().deleteMany({ teamId }),
    ])
    await seedTeam([{ userId }, { userId: otherId }])
    ana = await newBot('Ana')
    bia = await newBot('Bia', false)
    other = await newBot('Of someone else', true, otherId)
  })

  for (const [name, service] of Object.entries(SERVICES)) {
    describe(name, () => {
      const connect = async (bots?: object) => {
        const started = await service.start(bots)

        expect(started.status).toBe(200)
        await service.finish(started)

        return (await service.account())!
      }

      test('without a choice, as an app from before sends, it starts with no Bot', async () => {
        expect(await connect()).toEqual({ bots: [], newBots: false })
        await newBot('Later')
        expect(await service.account()).toEqual({ bots: [], newBots: false })
      })

      test('all opens it to the Bots confirmed by name, and to the ones made later', async () => {
        const kept = await connect(await all())

        expect(kept.newBots).toBe(true)
        expect(new Set(kept.bots)).toEqual(new Set([ana, bia]))
        const later = await newBot('Later')
        const byBot = await newBot('Made by a Bot', false)
        const theirs = await newBot('Of someone else, later', true, otherId)
        const { bots } = (await service.account())!

        expect(bots).toContain(later)
        expect(bots).not.toContain(byBot)
        expect(bots).not.toContain(theirs)
      })

      test('a Bot turned off in the list stays out', async () => {
        expect((await connect(await all([bia]))).bots).toEqual([ana])
      })

      test('a Bot that becomes a Job and a Bot again keeps the access it had', async () => {
        const kept = await connect(await all([bia]))

        for (const bot of [ana, bia]) {
          expect(await setConversationAvatar(bot, null, userId)).toBe(true)
          expect(await claimBotAvatar(bot, '07-ada', userId, true)).toBe(true)
          await openAccountsToNewBot(userId, teamId, bot)
        }
        expect(kept).toEqual({ bots: [ana], newBots: true })
        expect(await service.account()).toEqual(kept)
        expect((await service.allow(bia)).status).toBe(200)
        expect(new Set((await service.account())!.bots)).toEqual(new Set([ana, bia]))
      })

      test('a list that changed is refused before anything opens at the service', async () => {
        const seen = await all()

        await newBot('Came meanwhile')
        const refused = await service.start(seen)

        expect(refused.status).toBe(409)
        expect(await refused.json()).toMatchObject({
          error: { code: 'connection_policy_changed' },
        })
        expect(await pending()).toBe(0)
        expect(await service.account()).toBeNull()
      })

      test('picked Bots are only the person’s own, and none made later gets in', async () => {
        const kept = await connect({
          mode: 'selected',
          botIds: [ana, other],
          confirmAllActions: true,
        })

        expect(kept).toEqual({ bots: [ana], newBots: false })
        await newBot('Later')
        expect(await service.account()).toEqual(kept)
      })

      test('a project’s Bot is never listed, named, let in later or turned on', async () => {
        const its = await projectBot('project-1')
        const everyone = await all()

        expect(new Set(everyone.botIds)).toEqual(new Set([ana, bia]))
        expect(
          (await service.start({ ...everyone, botIds: [...everyone.botIds, its] })).status,
        ).toBe(409)
        expect(await pending()).toBe(0)
        const kept = await connect(everyone)

        await projectBot('project-2')
        expect((await service.allow(its)).status).toBe(400)
        expect(await service.account()).toEqual(kept)
        expect((await service.allow(ana)).status).toBe(200)
      })

      test('a project’s Bot picked by its id stays out', async () => {
        const its = await projectBot('project-1')

        expect(
          (await connect({ mode: 'selected', botIds: [ana, its], confirmAllActions: true })).bots,
        ).toEqual([ana])
      })

      test('a choice without its confirmation is not taken', async () => {
        const { confirmAllActions: _, ...bare } = await all()

        expect((await service.start(bare)).status).toBe(400)
        expect(await pending()).toBe(0)
      })

      test('an agent or a CLI token neither connects nor opens it to later Bots', async () => {
        await connect()
        for (const caller of [
          { sessionId: undefined, agentRun: { id: 'run' } },
          { sessionId: 'session', cliToken: { kind: 'agent' } },
        ]) {
          expect((await service.start(await all(), caller)).status).toBe(403)
          expect(
            (await service.setNewBots({ allowed: true, confirmAllActions: true }, caller)).status,
          ).toBe(403)
        }
        expect(await service.account()).toEqual({ bots: [], newBots: false })
      })

      test('the switch asks for the confirmation, and changes no Bot the person has', async () => {
        await connect({ mode: 'selected', botIds: [ana], confirmAllActions: true })
        expect((await service.setNewBots({ allowed: true })).status).toBe(400)
        expect((await service.setNewBots({ allowed: true, confirmAllActions: true })).status).toBe(
          200,
        )
        expect(await service.account()).toEqual({ bots: [ana], newBots: true })
        const later = await newBot('Later')

        expect((await service.setNewBots({ allowed: false })).status).toBe(200)
        await newBot('After it was turned off')
        expect(await service.account()).toEqual({ bots: [ana, later], newBots: false })
      })
    })
  }

  test('a full list takes no other Bot, and the Bot is made all the same', async () => {
    const { start, account } = SERVICES.Otto!

    await start(await all())
    await ottoConnections().updateOne(
      { teamId },
      { $set: { botIds: Array.from({ length: MAX_ACCOUNT_BOTS }, (_, at) => `b${String(at)}`) } },
    )
    const later = await newBot('Later')

    expect(await agentConversations().countDocuments({ sessionId: later })).toBe(1)
    expect((await account())!.bots).toHaveLength(MAX_ACCOUNT_BOTS)
  })

  test('signing in again to an account the service cannot confirm is the same ends with no Bot', async () => {
    const { start, finish, account } = SERVICES['an official connector']!

    await finish(await start({ mode: 'selected', botIds: [ana], confirmAllActions: true }))
    const [row] = await officialMcpConnections().find({ teamId }).toArray()
    const again = await call('/official/helium10/start', {
      initiator,
      acceptBroad: true,
      connection: row!._id.toHexString(),
      bots: await all(),
    })

    await finish(again)
    expect(await account()).toEqual({ bots: [], newBots: false })
  })

  test('Todoist opens no project with the choice, gives the Bots every action, and a second sign-in changes neither', async () => {
    const { start, finish } = SERVICES.Todoist!
    const row = () => todoistConnections().findOne({ teamId, purpose: 'bots' })

    await finish(await start(await all([bia])))
    expect(await row()).toMatchObject({
      bots: [{ botId: ana, effects: EVERY_ACTION }],
      allProjects: false,
      projectIds: [],
    })
    await finish(await start(await all()))
    expect(await row()).toMatchObject({
      bots: [{ botId: ana, effects: EVERY_ACTION }],
      allProjects: false,
      projectIds: [],
    })
  })

  test('the sync with My tasks takes no choice of Bots', async () => {
    const refused = await call('/todoist/start', {
      purpose: 'sync',
      initiator,
      bots: await all(),
    })

    expect(refused.status).toBe(400)
  })
})
