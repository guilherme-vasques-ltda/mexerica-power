import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { createBot } from '@/lib/agent/bots'
import { agentConversations } from '@/lib/agent/db'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler, notFoundHandler } from '@/lib/errors'

import { createBotFromMaker } from './bot-from-maker'
import { createComposioConnectionStore } from './composio-connection-flow'
import { createComposioConnectionRoutes } from './composio-connection-routes'
import { composioConnections } from './composio-connections'
import { createBotAccessRoutes } from './connection-bot-access-routes'
import { catalogConnectionKey } from './connection-policy'
import {
  allBotsOf,
  authorizeConnectionDispatch,
  inheritConnectionPolicies,
  mongoConnectionPolicyStore as policies,
} from './connection-policy-store'
import { MEXERICA_TEAM_DATA } from './team-data/registry'

import type { TeamAuthVariables } from '@/middleware/auth'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const team = new ObjectId().toHexString()
const otherTeam = new ObjectId().toHexString()
const ana = new ObjectId().toHexString()
const bia = new ObjectId().toHexString()
const publicBackendUrl = config.agent.publicBackendUrl
const ALL = { mode: 'all', confirmAllActions: true }

const accounts = new Map<string, object>()
let active = true
const request = <T>(method: string, path: string, body?: unknown): Promise<T> => {
  if (method === 'POST' && path === '/connected_accounts/link') {
    const { user_id, auth_config_id } = body as { user_id: string; auth_config_id: string }
    const id = `ca_${new ObjectId().toHexString()}`

    accounts.set(id, {
      status: active ? 'ACTIVE' : 'INITIATED',
      user_id,
      toolkit: { slug: 'notion' },
      auth_config: { id: auth_config_id },
    })

    return Promise.resolve({
      redirect_url: `https://connect.composio.dev/link/${id}`,
      connected_account_id: id,
    } as T)
  }
  const id = path.split('/').pop() ?? ''

  if (method === 'DELETE') accounts.delete(id)

  return Promise.resolve((accounts.get(id) ?? {}) as T)
}
const store = createComposioConnectionStore({
  request,
  catalog: {
    findService: (slug: string) =>
      Promise.resolve({
        slug,
        name: 'Notion',
        description: '',
        logoUrl: null,
        authState: 'composio_managed' as const,
      }),
  },
  authConfigId: (slug: string) => Promise.resolve(`ac_${slug}`),
})
const connections = createComposioConnectionRoutes(
  {
    mexericaComposioCatalog: true,
    mexericaConnectionNames: false,
    composio: { apiKey: 'test-key' },
  },
  store,
)
const access = createBotAccessRoutes((userId, teamId) =>
  Promise.resolve(teamId === team && [ana, bia].includes(userId) ? 'EDITOR' : null),
)

function call(userId: string, path: string, body?: object, method = body ? 'POST' : 'GET') {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.notFound(notFoundHandler)
  app.use('*', async (c, next) => {
    c.set('userId', userId)
    c.set('teamId', team)
    c.set('sessionId', 'session')
    await next()
  })
  app.route('/c', connections.team)
  app.route('/public', connections.callback)
  app.route('/p', access)

  return app.request(path, {
    method,
    ...(body && {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  })
}

/** Signs in to one new account, as the browser would, with the choice confirmed before it. */
async function connect(bots?: object, userId = ana) {
  const started = await call(userId, '/c/start', { toolkit: 'notion', ...(bots && { bots }) })

  expect(started.status).toBe(200)
  const { state } = (await started.json()) as { state: string }
  const page = await (await call(userId, `/public/callback?state=${state}&status=success`)).text()
  const code = /code=([A-Za-z0-9_-]+)/u.exec(page)?.[1]

  return call(userId, '/c/complete', { state, code })
}
const connected = async (bots?: object, userId = ana) => {
  const done = await connect(bots, userId)

  expect(done.status).toBe(200)

  return ((await done.json()) as { id: string }).id
}

async function bot(sessionId: string, userId = ana, fields: object = {}) {
  await agentConversations().insertOne({
    sessionId,
    userId,
    teamId: team,
    avatar: 'pomar',
    madeByOwner: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...fields,
  } as never)
}

const pair = (botId: string, id: string, teamId = team) => ({
  teamId,
  botId,
  connection: catalogConnectionKey(id),
})
/** Whether the server lets the Bot run a classified action, through the gate every call takes. */
const runs = (botId: string, id: string, effect: 'read' | 'delete' = 'delete', teamId = team) =>
  authorizeConnectionDispatch(pair(botId, id, teamId), { effects: [effect], verified: true }, () =>
    Promise.resolve(true),
  ).catch(() => false)
const pathOf = (id: string) =>
  `/p/${team}/connections/${encodeURIComponent(catalogConnectionKey(id))}/bots`
const save = (id: string, choice: object, revision: number, userId = ana) =>
  call(userId, pathOf(id), { choice, revision }, 'PUT')
const view = async (id: string) => (await call(ana, pathOf(id))).json()

async function clean() {
  await composioConnections().deleteMany({ teamId: team })
  await db().collection('mexerica_composio_connection_pending').deleteMany({ teamId: team })
  await db()
    .collection('mexerica_connection_policies')
    .deleteMany({ teamId: { $in: [team, otherTeam] } })
  await agentConversations().deleteMany({ teamId: { $in: [team, otherTeam] } })
  await db()
    .collection('mexerica_composio_members')
    .deleteMany({ _id: { $in: [ana, bia, `team:${team}`] } } as never)
}

describe.skipIf(!mongoEnabled)('which Bots use a Mexerica Plugins account, with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    config.agent.publicBackendUrl = 'https://api.example.test'
  })

  beforeEach(async () => {
    await clean()
    active = true
    await bot('bot-1')
    await bot('bot-2')
    await bot('bot-bia', bia)
    await bot('bot-away', ana, { teamId: otherTeam })
  })

  afterAll(async () => {
    Object.assign(config.agent, { publicBackendUrl })
    await clean()
    await closeDb()
  })

  test('all, once confirmed: every Bot of the person here, one made later too, and no other', async () => {
    const id = await connected(ALL)

    expect(await runs('bot-1', id)).toBe(true)
    expect(await runs('bot-2', id)).toBe(true)
    await bot('bot-later')
    expect(await runs('bot-later', id)).toBe(true)

    expect(await runs('bot-bia', id)).toBe(false)
    expect(await runs('bot-away', id)).toBe(false)
    expect(await runs('bot-away', id, 'read', otherTeam)).toBe(false)
    expect(await runs('no-such-bot', id)).toBe(false)
    expect(await view(id)).toEqual({ mode: 'all', revision: 1 })
  })

  test('a Bot put away, and a plain conversation, take nothing from it', async () => {
    const id = await connected(ALL)

    await bot('bot-archived', ana, { archivedAt: new Date() })
    await bot('chat', ana, { avatar: null })
    expect(await runs('bot-archived', id)).toBe(false)
    expect(await runs('chat', id)).toBe(false)
  })

  test('no choice sent, as an older app does, leaves the new account closed', async () => {
    const id = await connected()

    expect(await runs('bot-1', id, 'read')).toBe(false)
    expect(await view(id)).toEqual({ mode: 'selected', revision: 0 })
  })

  test('nothing is granted without the confirmation, nor by a sign-in that never finished', async () => {
    const start = (bots: object) => call(ana, '/c/start', { toolkit: 'notion', bots })

    expect((await start({ mode: 'all' })).status).toBe(400)
    expect((await start({ mode: 'selected', botIds: ['bot-1'] })).status).toBe(400)
    active = false
    expect((await connect(ALL)).status).toBe(400)
    expect(
      await db().collection('mexerica_connection_policies').countDocuments({ teamId: team }),
    ).toBe(0)
  })

  test('only the picked Bots get the account, and never one that is not the person’s', async () => {
    const id = await connected({
      mode: 'selected',
      botIds: ['bot-1', 'bot-bia', 'bot-away'],
      confirmAllActions: true,
    })

    expect(await runs('bot-1', id)).toBe(true)
    expect(await runs('bot-2', id, 'read')).toBe(false)
    expect(await runs('bot-bia', id, 'read')).toBe(false)
    expect(await runs('bot-away', id, 'read')).toBe(false)
    await bot('bot-later')
    expect(await runs('bot-later', id, 'read')).toBe(false)
  })

  test('two accounts of one service keep their own choices', async () => {
    const first = await connected(ALL)
    const second = await connected()

    expect(await runs('bot-1', first)).toBe(true)
    expect(await runs('bot-1', second, 'read')).toBe(false)
  })

  test('a reconnection takes no choice and leaves the account it replaces as it was', async () => {
    const id = await connected()

    expect(
      (await call(ana, '/c/start', { toolkit: 'notion', reconnect: id, bots: ALL })).status,
    ).toBe(400)
    expect(await runs('bot-1', id, 'read')).toBe(false)
  })

  test("a Bot's own choice stands over all: closed stays closed, a level stays the level", async () => {
    const id = await connected(ALL)

    await policies.save(pair('bot-1', id), { mode: 'none', effects: [] }, 0, ana)
    await policies.save(pair('bot-2', id), { mode: 'selected', effects: ['read'] }, 0, ana)
    expect(await runs('bot-1', id, 'read')).toBe(false)
    expect(await runs('bot-2', id, 'read')).toBe(true)
    expect(await runs('bot-2', id, 'delete')).toBe(false)

    const picked = { mode: 'selected', botIds: ['bot-2'], confirmAllActions: true }

    expect((await save(id, picked, 1)).status).toBe(200)
    expect(await runs('bot-2', id, 'delete')).toBe(false)
    expect((await save(id, ALL, 2)).status).toBe(200)
    expect(await runs('bot-1', id, 'read')).toBe(false)
    expect(await runs('bot-2', id, 'delete')).toBe(false)
  })

  test('going from all to picked revokes at once, for Bots made later too', async () => {
    const id = await connected(ALL)
    const picked = { mode: 'selected', botIds: ['bot-1'], confirmAllActions: true }

    await bot('bot-later')
    expect(await runs('bot-later', id)).toBe(true)
    expect(await (await save(id, picked, 1)).json()).toEqual({ mode: 'selected', revision: 2 })
    expect(await runs('bot-1', id)).toBe(true)
    expect(await runs('bot-2', id, 'read')).toBe(false)
    expect(await runs('bot-later', id, 'read')).toBe(false)
    expect((await save(id, { ...picked, botIds: [] }, 2)).status).toBe(200)
    expect(await runs('bot-1', id, 'read')).toBe(false)
  })

  test('a save over a list that changed meanwhile is refused and changes nothing', async () => {
    const id = await connected(ALL)

    expect((await save(id, { ...ALL, mode: 'selected', botIds: [] }, 0)).status).toBe(409)
    expect(await runs('bot-1', id)).toBe(true)
  })

  test('nobody else reads or changes it: not another member, another team or a moved account', async () => {
    const id = await connected(ALL)

    expect((await call(bia, pathOf(id))).status).toBe(404)
    expect((await save(id, ALL, 1, bia)).status).toBe(404)
    expect((await call(ana, pathOf(id).replace(team, otherTeam))).status).toBe(404)
    expect((await call(ana, pathOf(id).replace('composio', 'personal'))).status).toBe(404)
    await composioConnections().updateOne(
      { _id: new ObjectId(id) },
      { $set: { migratedFrom: { kind: 'personal', id: new ObjectId() } } },
    )
    expect((await call(ana, pathOf(id))).status).toBe(404)
  })

  test('removing the account closes it for every Bot', async () => {
    const id = await connected(ALL)

    expect((await call(ana, `/c/${id}`, undefined, 'DELETE')).status).toBe(204)
    expect((await policies.read(pair(allBotsOf(ana), id)))?.mode).toBe('none')
    expect(await runs('bot-1', id, 'read')).toBe(false)
  })

  test("deleting a person's account erases their choice for all Bots, and no one else's", async () => {
    const mine = await connected(ALL)
    const theirs = await connected(ALL, bia)
    const entry = MEXERICA_TEAM_DATA.find(
      ({ collection }) => collection === 'mexerica_connection_policies',
    )
    const rows = (userId: string) =>
      db()
        .collection('mexerica_connection_policies')
        .countDocuments({ botId: allBotsOf(userId) })

    expect([await rows(ana), await rows(bia)]).toEqual([1, 1])
    await entry?.eraseAccount?.(ana)
    expect([await rows(ana), await rows(bia)]).toEqual([0, 1])
    expect([await runs('bot-1', mine), await runs('bot-bia', theirs)]).toEqual([false, true])
  })

  test('it opens no older kind of connection, and nothing that could not be verified', async () => {
    const id = await connected(ALL)
    const older = { teamId: team, botId: 'bot-1', connection: `personal:${id}` }

    await policies.save({ ...older, botId: allBotsOf(ana) }, { mode: 'all', effects: [] }, 0, ana)
    expect(await policies.read(older)).toBeNull()
    expect(
      await authorizeConnectionDispatch(
        pair('bot-1', id),
        { effects: ['read'], verified: false },
        () => Promise.resolve(true),
      ).catch(() => false),
    ).toBe(false)
  })

  test("a Bot made by another keeps its maker's closed choice over all", async () => {
    const id = await connected(ALL)

    await policies.save(pair('bot-1', id), { mode: 'none', effects: [] }, 0, ana)
    await bot('bot-child')
    await inheritConnectionPolicies(team, 'bot-1', 'bot-child', ana)
    expect(await runs('bot-child', id, 'read')).toBe(false)
  })

  const none = { mode: 'none' as const, effects: [] }
  const picking = (...botIds: string[]) => ({ mode: 'selected', botIds, confirmAllActions: true })
  const made = {
    credentialAccess: null,
    title: 'Pomar',
    agentRuntime: 'claude-code' as const,
    runtimeId: 'fixture',
    runtimeLabel: 'fixture',
  }
  const byMaker = (sessionId: string) =>
    createBotFromMaker({ sessionId }, ana, team, false, {
      ...made,
      source: { via: 'create_bot', sessionId },
    })

  test('all reaches only a Bot its owner is known to have made', async () => {
    const id = await connected(ALL)
    const make = (madeByOwner?: boolean) =>
      createBot(ana, team, false, { ...made, source: { via: 'new_bot' }, madeByOwner })
    const mine = await make(true)
    const byToken = await make(false)

    await bot('bot-older', ana, { madeByOwner: undefined })
    expect(await runs(mine.sessionId, id)).toBe(true)
    expect(await runs(byToken.sessionId, id, 'read')).toBe(false)
    expect(await runs('bot-older', id, 'read')).toBe(false)
    const listed = await call(ana, `/p/${team}/bots-to-confirm`)

    expect(new Set(((await listed.json()) as { botIds: string[] }).botIds)).toEqual(
      new Set([byToken.sessionId, 'bot-older']),
    )
    expect((await call(ana, `/p/${otherTeam}/bots-to-confirm`)).status).toBe(404)
  })

  test('its owner opens a Bot of unknown origin by naming it, and no one else’s', async () => {
    await bot('bot-older', ana, { madeByOwner: undefined })
    await bot('bot-token', ana, { madeByOwner: undefined })
    const id = await connected({ ...ALL, botIds: ['bot-older', 'bot-bia'] })

    expect(await runs('bot-older', id)).toBe(true)
    expect(await runs('bot-token', id, 'read')).toBe(false)
    expect(await runs('bot-bia', id, 'read')).toBe(false)
    expect((await save(id, picking('bot-1'), 1)).status).toBe(200)
    expect(await runs('bot-older', id, 'read')).toBe(false)
  })

  test('a Bot an agent makes gets what its maker has now, and no more', async () => {
    const id = await connected(ALL)

    await bot('task', ana, { avatar: null })
    await policies.save(pair('bot-2', id), none, 0, ana)
    const [open, closed, plain] = [
      await byMaker('bot-1'),
      await byMaker('bot-2'),
      await byMaker('task'),
    ]

    expect(await runs(open.sessionId, id)).toBe(true)
    expect(await runs(closed.sessionId, id, 'read')).toBe(false)
    expect(await runs(plain.sessionId, id, 'read')).toBe(false)
    expect((await save(id, picking('bot-1'), 1)).status).toBe(200)
    expect(await runs(open.sessionId, id, 'read')).toBe(false)
  })

  test('a list read before a Bot was turned off elsewhere is refused whole', async () => {
    const id = await connected(ALL)

    await policies.save(pair('bot-1', id), none, 0, ana)
    for (const choice of [picking('bot-2', 'bot-1'), { ...ALL, botIds: ['bot-1'] }]) {
      expect((await save(id, choice, 1)).status).toBe(409)
      expect(await runs('bot-1', id, 'read')).toBe(false)
      expect(await policies.read(pair(allBotsOf(ana), id))).toMatchObject({
        mode: 'all',
        revision: 1,
      })
    }
  })

  test('a Bot screen read under all does not open the Bot after others were picked', async () => {
    const id = await connected(ALL)
    const shown = await policies.read(pair('bot-1', id))

    expect((await save(id, picking('bot-2'), 1)).status).toBe(200)
    expect(
      await policies.save(
        pair('bot-1', id),
        { mode: 'selected', effects: ['read'] },
        shown?.revision ?? 0,
        ana,
      ),
    ).toBeNull()
    expect(await runs('bot-1', id, 'read')).toBe(false)
  })

  test('a custom level with no action stays so through every change of mode', async () => {
    const id = await connected(ALL)
    const custom = { mode: 'selected' as const, effects: [] }

    await policies.save(pair('bot-1', id), custom, 0, ana)
    for (const [revision, choice] of [picking('bot-1', 'bot-2'), ALL, picking('bot-2')].entries()) {
      expect((await save(id, choice, revision + 1)).status).toBe(200)
      expect(await policies.read(pair('bot-1', id))).toEqual({ ...custom, revision: 1 })
    }
  })
})
