import '@/routes/agent'

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { credentialSourceOf } from '@/lib/agent/db/credential-source'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { restoreArchivedConversation, setConversationArchived } from '@/lib/agent/db/archive'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { assertConversationRuntimeAvailable } from '@/lib/claude-code-preview/runtime-portability-store'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams, users } from '@/lib/identity/shared'
import { useIdentity } from '@/lib/test/doubles/identity'
import { requireAuth } from '@/middleware/auth'

import { LocalDiskProvider } from '../bot-storage/providers/local'
import { botStorageCapabilities, createBotStorageRoutes } from '../bot-storage/routes'
import {
  ensureBotStorageIndexes,
  storageFiles,
  storageSpaces,
  storageUsage,
} from '../bot-storage/store'
import { cloudDeviceId } from '../cloud-work/device'
import { moveBot } from '../projects/conversation'
import { projectIdOf } from '../projects/github-scope'
import { nestInProject } from '../projects/nesting'
import { MEXERICA_TEAM_DATA } from '../team-data/registry'
import { ORIGIN_CATALOG } from '../team-data/origin/catalog'

import { confirmBotDeletion } from './request'
import { BY_BOT, BY_SESSION } from './rows'
import { RECHECK_MS, runBotDeletion, sweepBotDeletions } from './run'
import { botDeletions, wasDeletedWithBot } from './store'

import type { BotStorageContext } from '../bot-storage/files'
import type { StorageFile } from '../bot-storage/types'
import type { MexericaBotStorageSettings } from '@/config/mexerica-bot-storage'
import type { AgentConversation } from '@/lib/agent/db'

const OWNER = new ObjectId().toHexString()
const ADMIN = new ObjectId().toHexString()
const TEAM = new ObjectId().toHexString()
const OTHER_TEAM = new ObjectId().toHexString()
const NAME = 'Ajudante de Vendas'
const owner = { teamId: TEAM, userId: OWNER }
const at = new Date()
let root = ''
let clock = at
let enabled = true
let who: { id: string; auth: Record<string, unknown> }
let bot = ''

useIdentity({
  authenticateToken: async () => ({ user: { id: who.id }, ...who.auth }),
  getTeamMembership: async (_user, id) =>
    id === TEAM ? { role: who.id === ADMIN ? 'ADMIN' : 'MEMBER' } : null,
})

const context = (disk = new LocalDiskProvider(root)): BotStorageContext => ({
  provider: disk,
  limit: () => Promise.resolve(1_000_000),
  maxFileBytes: 1_000_000,
  trashDays: 30,
  now: () => clock,
})
const app = new Hono()
  .route(
    '/agent',
    new Hono().use('*', requireAuth).route(
      '/',
      createBotStorageRoutes({
        settings: () =>
          ({ enabled: true, dir: root, botDeletion: enabled }) as MexericaBotStorageSettings,
        context: () => context(),
      }),
    ),
  )
  .onError(errorHandler)

const call = (method: string, path: string, body?: unknown, team = TEAM) =>
  app.request(`/agent/${path}?teamId=${team}`, {
    method,
    headers: { Authorization: 'Bearer test-token', 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
const preview = (team?: string) => call('GET', `bots/${bot}/mexerica-deletion`, undefined, team)
const confirm = (name = NAME, team?: string) =>
  call('POST', `bots/${bot}/mexerica-deletion`, { name }, team)

const conversation = (sessionId: string, changes: Partial<AgentConversation> = {}) =>
  ({
    sessionId,
    teamId: TEAM,
    userId: OWNER,
    title: sessionId,
    firstMessage: '',
    messageCount: 0,
    createdAt: at,
    lastActiveAt: at,
    ...changes,
  }) as AgentConversation

async function addFile(spaceId: string, size: number, changes: Partial<StorageFile> = {}) {
  const _id = crypto.randomUUID()
  const objectKey = `mexerica/v1/${TEAM}/bot/${spaceId}/${_id}`

  await new LocalDiskProvider(root).write(objectKey, new Response(new Uint8Array(size)).body!, size)
  await storageFiles().insertOne({
    _id,
    spaceId,
    teamId: TEAM,
    name: _id,
    folder: 'recebidos',
    size,
    contentType: 'text/plain',
    state: 'ready',
    origin: { kind: 'upload' },
    createdBy: { userId: OWNER },
    location: { provider: 'local' },
    objectKey,
    createdAt: at,
    updatedAt: at,
    ...changes,
  })

  return objectKey
}
const onDisk = async (key: string) => Boolean(await new LocalDiskProvider(root).read(key))
const addSpace = (ref: string, kind: 'bot' | 'group' = 'bot') =>
  storageSpaces().insertOne({
    _id: `space-${ref}`,
    ref,
    teamId: TEAM,
    kind,
    payerUserId: OWNER,
    location: { provider: 'local' },
    createdAt: at,
    updatedAt: at,
  })

type Row = { _id: string } & Record<string, unknown>
const names = { chat: '', topic: '', task: '', group: '' }
const deletion = () => botDeletions().findOne({ _id: bot })
const bytesUsed = async () => (await storageUsage().findOne({ _id: OWNER }))?.bytes
const finished = async () => {
  for (let i = 0; i < 100; i++) {
    if ((await deletion())?.state === 'done') return
    await Bun.sleep(20)
  }
  throw new Error('the deletion did not finish')
}

test('the server announces it only where the operator turned it on', () => {
  const settings = { enabled: true, shared: false }

  expect(botStorageCapabilities(settings as never)).not.toHaveProperty('botDeletion')
  expect(botStorageCapabilities({ ...settings, botDeletion: true } as never)).toMatchObject({
    botDeletion: true,
  })
  expect(botStorageCapabilities({ enabled: false, botDeletion: true } as never)).toEqual({})
})

test('every collection it empties is one the server knows', () => {
  const known = new Set([
    ...MEXERICA_TEAM_DATA.map((entry) => entry.collection),
    ...Object.keys(ORIGIN_CATALOG),
  ])

  expect(
    [...Object.keys(BY_SESSION), ...Object.keys(BY_BOT)].filter((name) => !known.has(name)),
  ).toEqual([])
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('deleting an archived Bot', () => {
  beforeAll(async () => {
    await connectDb()
    await ensureBotStorageIndexes()
    root = await mkdtemp(join(tmpdir(), 'bot-deletion-'))
    await users().insertOne({ _id: new ObjectId(OWNER), name: 'Fixture' } as never)
    await teams().insertOne({
      _id: new ObjectId(TEAM),
      members: [{ userId: new ObjectId(OWNER) }],
    } as never)
  })

  beforeEach(async () => {
    who = { id: OWNER, auth: { sessionId: 'sign-in' } }
    enabled = true
    clock = new Date()
    const id = crypto.randomUUID().slice(0, 8)

    bot = `bot-${id}`
    Object.assign(names, {
      chat: `chat-${id}`,
      topic: `topic-${id}`,
      task: `task-${id}`,
      group: `group-${id}`,
    })
    await agentConversations().insertMany([
      conversation(bot, { avatar: '07-ada', title: NAME, archivedAt: at }),
      conversation(names.chat, { kind: 'channel', agentSessionIds: [bot], archivedAt: at }),
      conversation(names.topic, { botTopicOf: bot }),
      conversation(names.task, { parentSessionId: bot, archivedAt: at }),
      conversation(names.group, {
        kind: 'channel',
        group: true,
        agentSessionIds: [bot, 'another-bot'],
        participantIds: [OWNER, ADMIN],
      }),
    ])
    await agentMessages().insertMany(
      [bot, names.chat, names.topic, names.task, names.group].map(
        (sessionId, index) =>
          ({
            sessionId,
            userId: OWNER,
            index,
            role: 'user',
            content: 'oi',
            createdAt: at,
          }) as never,
      ),
    )
    await addSpace(bot)
    await addSpace(names.group, 'group')
    await storageUsage().insertOne({ _id: OWNER, bytes: 1_000, updatedAt: at } as never)
  })

  afterEach(async () => {
    const mine = { teamId: TEAM }

    await Promise.all([
      agentConversations().deleteMany(mine),
      agentMessages().deleteMany({ userId: OWNER }),
      storageSpaces().deleteMany(mine),
      storageFiles().deleteMany(mine),
      storageUsage().deleteMany({ _id: OWNER }),
      agentTriggers().deleteMany(mine),
      botDeletions().deleteMany(mine),
    ])
  })

  afterAll(async () => {
    await users().deleteOne({ _id: new ObjectId(OWNER) })
    await teams().deleteOne({ _id: new ObjectId(TEAM) })
    await rm(root, { recursive: true, force: true })
    await closeDb()
  })

  test('the person sees what goes and what stays before anything changes', async () => {
    await addFile(`space-${bot}`, 300)
    await addFile(`space-${bot}`, 50, { state: 'unavailable' })
    await addFile(`space-${names.group}`, 900)
    const response = await preview()

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      name: NAME,
      busy: false,
      deletes: {
        files: { count: 2, bytes: 300, onComputer: 0 },
        documents: { count: 0, bytes: 0, onComputer: 0 },
        messages: 3,
        topics: 1,
        triggers: 0,
        whatsapp: false,
      },
      keeps: { tasks: 1, groups: 1, documents: 0 },
    })
    expect(await deletion()).toBeNull()
    expect(await storageFiles().countDocuments({ teamId: TEAM })).toBe(3)
  })

  test('only its owner, signed in to the app, may look or confirm', async () => {
    for (const [person, status] of [
      [{ id: ADMIN, auth: { sessionId: 'sign-in' } }, 404],
      [{ id: OWNER, auth: {} }, 403],
      [{ id: OWNER, auth: { sessionId: 'sign-in', agentRun: true } }, 403],
      [{ id: OWNER, auth: { sessionId: 'sign-in', cliToken: { kind: 'personal' } } }, 403],
      [{ id: OWNER, auth: { cliToken: { kind: 'agent' } } }, 403],
    ] as const) {
      who = person
      expect((await preview()).status).toBe(status)
      expect((await confirm()).status).toBe(status)
    }
    who = { id: OWNER, auth: { sessionId: 'sign-in' } }
    expect((await confirm(NAME, OTHER_TEAM)).status).toBeGreaterThanOrEqual(400)
    expect(await deletion()).toBeNull()
    expect(await agentConversations().countDocuments({ sessionId: bot })).toBe(1)
  })

  test('a Bot in use, a Task, a chat and a switched off server are refused', async () => {
    const mine = bot

    for (const id of [names.task, names.chat, names.topic, names.group]) {
      bot = id
      expect((await confirm(id)).status).toBe(404)
    }
    bot = mine
    await agentConversations().updateOne({ sessionId: bot }, { $unset: { archivedAt: '' } })
    expect((await preview()).status).toBe(404)
    expect((await confirm()).status).toBe(404)
    await agentConversations().updateOne({ sessionId: bot }, { $set: { archivedAt: at } })
    enabled = false
    expect((await confirm()).status).toBe(404)
    expect(await deletion()).toBeNull()
  })

  test('the typed name is checked on the server', async () => {
    for (const typed of ['ajudante de vendas', 'Ajudante', `${NAME}!`])
      expect((await confirm(typed)).status).toBe(400)
    expect(await deletion()).toBeNull()
    expect((await confirm(`  Ajudante   de Vendas `)).status).toBe(202)
    await finished()
  })

  test('being in the team is checked again in the transaction that takes the Bot', async () => {
    const members = { 'members.0.deletedAt': at }

    await teams().updateOne({ _id: new ObjectId(TEAM) }, { $set: members } as never)
    try {
      expect((await confirm()).status).toBe(404)
    } finally {
      await teams().updateOne({ _id: new ObjectId(TEAM) }, {
        $unset: { 'members.0.deletedAt': '' },
      } as never)
    }
    expect(await deletion()).toBeNull()
    expect(await agentConversations().countDocuments({ sessionId: bot })).toBe(1)
  })

  test('takes the Bot with its files, chats and topics, and leaves the rest', async () => {
    const mine = [
      await addFile(`space-${bot}`, 300),
      await addFile(`space-${bot}`, 100, { trashedAt: at }),
    ]
    const shared = await addFile(`space-${names.group}`, 500)
    const connection = new ObjectId()

    await db()
      .collection('mexerica_otto_connections')
      .insertOne({ _id: connection, teamId: TEAM, userId: OWNER, botIds: [bot, 'another-bot'] })
    await db()
      .collection('mexerica_bot_voice')
      .insertOne({ _id: bot as never, teamId: TEAM, userId: OWNER })
    await db()
      .collection('mexerica_alone_actions')
      .insertMany([
        { _id: `own-${bot}` as never, teamId: TEAM, userId: OWNER, sessionId: names.chat },
        { _id: `by-${bot}` as never, teamId: TEAM, userId: OWNER, sessionId: 'x', botId: bot },
        { _id: `kept-${bot}` as never, teamId: TEAM, userId: OWNER, sessionId: names.task },
      ])
    await agentTriggers().insertOne({
      teamId: TEAM,
      userId: OWNER,
      targetSessionId: bot,
      type: 'webhook',
      enabled: true,
      config: {},
      createdAt: at,
      updatedAt: at,
    } as never)
    const response = await confirm()
    const { deletion: shown } = (await response.json()) as { deletion: Record<string, unknown> }

    expect(response.status).toBe(202)
    // The space is not told until it is known.
    expect(shown).toEqual({
      id: bot,
      name: NAME,
      state: 'running',
      createdAt: expect.any(String) as string,
    })
    await finished()
    const listed = (await (await call('GET', 'mexerica-bot-deletions')).json()) as {
      deletions: unknown[]
    }

    expect(listed.deletions).toEqual([
      expect.objectContaining({ id: bot, state: 'done', freed: { bytes: 400, files: 2 } }),
    ])
    for (const key of mine) expect(await onDisk(key)).toBe(false)
    expect(await onDisk(shared)).toBe(true)
    expect(await bytesUsed()).toBe(600)
    expect(await storageSpaces().distinct('ref', { teamId: TEAM })).toEqual([names.group])
    expect(new Set(await agentConversations().distinct('sessionId', { teamId: TEAM }))).toEqual(
      new Set([names.task, names.group]),
    )
    expect(new Set(await agentMessages().distinct('sessionId', { userId: OWNER }))).toEqual(
      new Set([names.task, names.group]),
    )
    expect(await agentTriggers().countDocuments({ targetSessionId: bot })).toBe(0)
    expect(
      await db()
        .collection('mexerica_bot_voice')
        .countDocuments({ _id: bot as never }),
    ).toBe(0)
    expect(
      await db().collection('mexerica_alone_actions').distinct('_id', { teamId: TEAM }),
    ).toEqual([`kept-${bot}` as never])
    await db().collection('mexerica_alone_actions').deleteMany({ teamId: TEAM })
    expect(await db().collection('mexerica_otto_connections').findOne({ _id: connection })).toEqual(
      expect.objectContaining({ botIds: ['another-bot'] }),
    )
    expect(await agentConversations().findOne({ sessionId: names.group })).toMatchObject({
      agentSessionIds: ['another-bot'],
    })
    // Its Task hangs from nothing now, so it can still be found and brought back.
    expect(await agentConversations().findOne({ sessionId: names.task })).not.toHaveProperty(
      'parentSessionId',
    )
    await db().collection('mexerica_otto_connections').deleteOne({ _id: connection })
  })

  test('takes the image requests, the permission and the count of the Bot alone', async () => {
    const other = `${bot}-2`
    const orders = db().collection<Row>('mexerica_image_orders')
    const usage = db().collection<Row>('mexerica_image_usage')
    const choices = db().collection<Row>('mexerica_image_choices')
    const day = '2026-12-22'

    try {
      await orders.insertMany(
        [
          [bot, 'waiting'],
          [bot, 'running'],
          [bot, 'ready'],
          [other, 'ready'],
        ].map(([botId, state], index) => ({
          _id: `order-${bot}-${String(index)}`,
          teamId: TEAM,
          ownerUserId: OWNER,
          botId,
          sessionId: names.task,
          turnKey: `${bot}-${String(index)}`,
          prompt: 'uma casa azul',
          state,
        })),
      )
      await usage.insertMany(
        [bot, other].map((id) => ({
          _id: `${id}:${day}`,
          teamId: TEAM,
          payerUserId: OWNER,
          count: 1,
        })),
      )
      await choices.insertOne({ _id: OWNER, bots: [bot, other], updatedAt: at })
      expect((await confirm()).status).toBe(202)
      await finished()
      expect(await orders.distinct('botId', { teamId: TEAM })).toEqual([other])
      expect(await usage.distinct('_id', { teamId: TEAM })).toEqual([`${other}:${day}`])
      expect(await choices.findOne({ _id: OWNER })).toMatchObject({ bots: [other] })
    } finally {
      await orders.deleteMany({ teamId: TEAM })
      await usage.deleteMany({ teamId: TEAM })
      await choices.deleteOne({ _id: OWNER })
    }
  })

  test('fal.ai is asked to stop its images while the orders are still there', async () => {
    const orders = db().collection<Row>('mexerica_image_orders')
    const seen: unknown[] = []

    try {
      await orders.insertOne({
        _id: `order-${bot}`,
        teamId: TEAM,
        ownerUserId: OWNER,
        botId: bot,
        sessionId: names.task,
        turnKey: bot,
        state: 'running',
      })
      await confirmBotDeletion(owner, bot, NAME, clock)
      await runBotDeletion(
        {
          context: context(),
          stopImages: async (botId) => {
            seen.push([botId, await orders.countDocuments({ botId })])
          },
        },
        bot,
      )
      expect(seen).toEqual([[bot, 1]])
      expect(await orders.countDocuments({ botId: bot })).toBe(0)
    } finally {
      await orders.deleteMany({ teamId: TEAM })
    }
  })

  test('the cloud computer of each of its conversations ends, and is asked again until it does', async () => {
    const ended: string[] = []
    let down = true
    const deps = {
      context: context(),
      endCloudWork: async ({ workId, teamId, userId }: Record<string, string>) => {
        expect({ teamId, userId }).toEqual(owner)
        if (down) throw new Error('down')
        ended.push(workId!)
      },
    }

    await confirmBotDeletion(owner, bot, NAME, clock)
    await runBotDeletion(deps, bot)
    expect(await deletion()).toMatchObject({ state: 'running', waiting: 'retry' })
    down = false
    await runBotDeletion(deps, bot)
    const over = (await deletion())!

    expect(over.state).toBe('done')
    expect(ended).toEqual(over.sessionIds)
  })

  test('a cloud computer that a Task left behind still works on stays', async () => {
    const ended: string[] = []
    const deviceId = cloudDeviceId({ workId: bot, ...owner })

    await agentConversations().updateOne(
      { sessionId: names.task },
      { $set: { runtimeId: localRuntimeId({ userId: OWNER, deviceId, provider: 'pi' }) } },
    )
    await confirmBotDeletion(owner, bot, NAME, clock)
    await runBotDeletion(
      {
        context: context(),
        endCloudWork: async ({ workId }) => {
          ended.push(workId)
        },
      },
      bot,
    )
    const over = (await deletion())!

    expect(over.state).toBe('done')
    expect(over.sessionIds).not.toContain(names.task)
    expect(ended).toEqual(over.sessionIds.filter((id) => id !== bot))
  })

  test('stopped half way, it goes on without taking or counting anything twice', async () => {
    const keys = await Promise.all([10, 20, 40].map((size) => addFile(`space-${bot}`, size)))
    const removed: string[] = []

    // The bytes of the second file go and the server stops before its record does.
    class Stops extends LocalDiskProvider {
      override async remove(key: string) {
        await super.remove(key)
        removed.push(key)
        if (removed.length >= 2) throw new Error('stopped')
      }
    }
    await confirmBotDeletion(owner, bot, NAME, clock)
    await runBotDeletion({ context: context(new Stops(root)) }, bot)
    const half = (await deletion())!

    expect(half).toMatchObject({ state: 'running', waiting: 'storage', freedFiles: 1 })
    const shown = (await (await call('GET', 'mexerica-bot-deletions')).json()) as {
      deletions: Record<string, unknown>[]
    }

    expect(shown.deletions[0]).toMatchObject({ state: 'running', waiting: 'storage' })
    expect(shown.deletions[0]).not.toHaveProperty('freed')
    await sweepBotDeletions({ context: context() })
    expect(await deletion()).toMatchObject({ state: 'done', freedFiles: 3, freedBytes: 70 })
    expect(await bytesUsed()).toBe(930)
    for (const key of keys) expect(await onDisk(key)).toBe(false)
    await sweepBotDeletions({ context: context() })
    clock = new Date(clock.getTime() + RECHECK_MS + 1)
    await sweepBotDeletions({ context: context() })
    expect(await deletion()).toMatchObject({ state: 'done', freedFiles: 3, freedBytes: 70 })
    expect(await bytesUsed()).toBe(930)
  })

  test('two passes at once and two confirmations at once end in one deletion', async () => {
    await Promise.all([10, 20, 40].map((size) => addFile(`space-${bot}`, size)))
    const [first, second] = await Promise.all([
      confirmBotDeletion(owner, bot, NAME, clock),
      confirmBotDeletion(owner, bot, NAME, clock),
    ])

    expect(first._id).toBe(second._id)
    await Promise.all([1, 2, 3].map(() => runBotDeletion({ context: context() }, bot)))
    expect(await deletion()).toMatchObject({ state: 'done', freedFiles: 3, freedBytes: 70 })
    expect(await bytesUsed()).toBe(930)
  })

  test('a server that died holding it is followed by another after its lease', async () => {
    await addFile(`space-${bot}`, 10)
    await confirmBotDeletion(owner, bot, NAME, clock)
    await botDeletions().updateOne(
      { _id: bot },
      { $set: { leaseId: 'gone', leaseUntil: new Date(clock.getTime() + 60_000) } },
    )
    await sweepBotDeletions({ context: context() })
    expect(await deletion()).toMatchObject({ state: 'running', freedFiles: 0 })
    clock = new Date(clock.getTime() + 60_001)
    await sweepBotDeletions({ context: context() })
    expect(await deletion()).toMatchObject({ state: 'done', freedFiles: 1 })
  })

  test('nothing brings a deleted Bot back, and what a late turn wrote goes too', async () => {
    await confirmBotDeletion(owner, bot, NAME, clock)
    expect(await restoreArchivedConversation(bot, { source: 'turn', userId: OWNER })).toBe(false)
    expect(
      await setConversationArchived(names.chat, false, { source: 'user', userId: OWNER }),
    ).toEqual({ sessionIds: [] })
    expect(await wasDeletedWithBot(names.chat)).toBe(true)
    for (const id of [bot, names.chat, names.topic])
      await expect(assertConversationRuntimeAvailable(id)).rejects.toThrow('This Bot was deleted.')
    await assertConversationRuntimeAvailable(names.task)
    await runBotDeletion({ context: context() }, bot)
    await agentMessages().insertOne({
      sessionId: bot,
      userId: OWNER,
      index: 9,
      role: 'assistant',
      createdAt: at,
    } as never)
    clock = new Date(clock.getTime() + RECHECK_MS + 1)
    await sweepBotDeletions({ context: context() })
    expect(await agentMessages().countDocuments({ sessionId: bot })).toBe(0)
    expect(await wasDeletedWithBot(bot)).toBe(true)
  })

  test('a computer that is off holds only its own files, and is asked again', async () => {
    const here = await addFile(`space-${bot}`, 10)

    await addFile(`space-${bot}`, 90, {
      location: {
        provider: 'device',
        teamId: TEAM,
        spaceId: `space-${bot}`,
        userId: OWNER,
        deviceId: 'off',
      },
    })
    await confirmBotDeletion(owner, bot, NAME, clock)
    await runBotDeletion({ context: context() }, bot)
    expect(await onDisk(here)).toBe(false)
    expect(await deletion()).toMatchObject({ state: 'running', freedFiles: 1, freedBytes: 10 })
  })

  test('the agent folders are asked for until they go, without holding the result', async () => {
    const asked: number[] = []

    await agentConversations().updateOne(
      { sessionId: bot },
      {
        $set: {
          archiveHomePendingEpochs: [{ epoch: 4, runtimeId: 'r', provider: 'claude-code' }],
        },
      },
    )
    await confirmBotDeletion(owner, bot, NAME, clock)
    let off = true
    const deps = {
      context: context(),
      reclaimHome: async (_team: string, home: { epoch: number }) => {
        asked.push(home.epoch)

        return !off
      },
    }

    await runBotDeletion(deps, bot)
    expect(await deletion()).toMatchObject({ state: 'done', homes: [{ epoch: 4 }] })
    off = false
    clock = new Date(clock.getTime() + RECHECK_MS + 1)
    await sweepBotDeletions(deps)
    expect(await deletion()).toMatchObject({ homes: [] })
    expect(asked).toEqual([4, 4])
  })

  test('a Task of its private topic is left with no credentials, as the topic had none', async () => {
    const below = `${bot}-below`

    await agentConversations().insertOne(
      conversation(below, { parentSessionId: names.topic }) as never,
    )
    await confirmBotDeletion(owner, bot, NAME, clock)
    await runBotDeletion({ context: context() }, bot)
    const left = await agentConversations().findOne({ sessionId: below })

    expect(left).not.toHaveProperty('parentSessionId')
    expect(left?.credentialAccess).toMatchObject({ githubInstallationIds: [], deviceIds: [] })
  })

  test('what was under it is still held to its project, and gets nothing else from it', async () => {
    const [task, nested, placed] = ['task', 'nested', 'placed'].map((name) => `${bot}-in-${name}`)

    await agentConversations().updateOne({ sessionId: bot }, { $set: { mexericaProjectId: 'p1' } })
    await agentConversations().insertMany([
      conversation(task!, { parentSessionId: bot }),
      conversation(nested!, { parentSessionId: bot, avatar: '07-ada' }),
      conversation(placed!, { parentSessionId: bot, mexericaProjectId: 'p2' }),
    ] as never)
    const projects = () =>
      Promise.all([task, nested, placed].map(async (id) => (await projectIdOf(id!))?.projectId))

    expect(await projects()).toEqual(['p1', 'p1', 'p2'])
    await confirmBotDeletion(owner, bot, NAME, clock)
    expect(await projects()).toEqual(['p1', 'p1', 'p2'])
    await runBotDeletion({ context: context() }, bot)
    expect(await projects()).toEqual(['p1', 'p1', 'p2'])
    expect(await agentConversations().findOne({ sessionId: task })).not.toHaveProperty(
      'mexericaProjectId',
    )
    await nestInProject(owner, task!, null)
    expect(await projects()).toEqual(['p1', 'p1', 'p2'])
    await moveBot({ ...owner, sessionId: nested!, projectId: null })
    expect(await projects()).toEqual(['p1', undefined, 'p2'])
  })

  test('its Tasks keep the credentials and computers chosen for the Bot, and no more', async () => {
    const chosen = { awsRoleIds: ['role'], notionIntegrationIds: [], deviceIds: ['computer'] }
    const own = { awsRoleIds: ['other'] }
    const nested = `${bot}-nested`
    const theirs = `${bot}-theirs`
    const set = (sessionId: string, credentialAccess: unknown) =>
      agentConversations().updateOne({ sessionId }, { $set: { credentialAccess } } as never)

    await agentConversations().insertMany([
      conversation(nested, { parentSessionId: bot, avatar: '07-ada' }),
      conversation(theirs, { parentSessionId: bot, userId: ADMIN }),
    ])
    await set(bot, chosen)
    await set(nested, own)
    const before = (await credentialSourceOf(names.task!))?.credentialAccess

    expect(before).toMatchObject(chosen)
    await confirmBotDeletion(owner, bot, NAME, clock)
    // From the first moment, before anything else is taken.
    expect((await credentialSourceOf(names.task!))?.credentialAccess).toEqual(before)
    await runBotDeletion({ context: context() }, bot)
    expect((await credentialSourceOf(names.task!))?.credentialAccess).toEqual(before)
    expect((await credentialSourceOf(nested))?.credentialAccess).toEqual(own as never)
    expect((await credentialSourceOf(theirs))?.credentialAccess).toBeUndefined()
  })

  test('erasing the team or the account waits for an open deletion', async () => {
    const entry = MEXERICA_TEAM_DATA.find((row) => row.collection === 'mexerica_bot_deletions')!

    await confirmBotDeletion(owner, bot, NAME, clock)
    await expect(entry.eraseTeam!(TEAM)).rejects.toThrow('still running')
    await expect(entry.eraseAccount!(OWNER)).rejects.toThrow('still running')
    await runBotDeletion({ context: context() }, bot)
    await entry.eraseTeam!(TEAM)
    expect(await deletion()).toBeNull()
  })
})
