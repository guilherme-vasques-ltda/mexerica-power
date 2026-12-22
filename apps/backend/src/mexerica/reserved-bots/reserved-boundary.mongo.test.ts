// The boundary as an agent meets it: the whole app, the credential the server really gives an agent (a
// run's token, a conversation's token, an agent token) and what is stored. No observer is made by hand.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { mexericaReservedBotsConfig } from '@/config/mexerica-reserved-bots'
import { addChannelAgent, removeChannelAgent } from '@/lib/agent/db/bot-membership'
import { countUnreadConversations } from '@/lib/agent/db/read-state'
import { agentConversations } from '@/lib/agent/db/shared'
import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { closeDb, connectDb, db } from '@/lib/db'
import { signNuphosToken } from '@/lib/identity/auth'
import { cliTokens, mintCliToken } from '@/lib/identity/cli-tokens'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import {
  isHiddenSession,
  outsideHiddenSessions,
  runWithHiddenSessions,
} from '@/lib/identity/token-team-scope'
import { JOURNAL_COLLECTION } from '@/lib/journal'
import { fileTransferGroups, fileTransferItems } from '@/models'

import { assertRoomBelow, reservedRootOf, reservedViewFor } from './boundary'

const { app } = await import('@/index-app')

const id = () => new ObjectId().toHexString()
const uuid = () => crypto.randomUUID()
const owner = id()
const teamId = id()
const calmTeam = id()
const date = new Date()

const secret = uuid()
const secretChild = uuid()
const plain = uuid()
const plainChild = uuid()
const calmChain = Array.from({ length: 30 }, () => uuid())

const base = (sessionId: string, extra: Record<string, unknown> = {}) => ({
  sessionId,
  userId: owner,
  teamId,
  title: `Bot ${sessionId.slice(0, 4)}`,
  firstMessage: 'hi',
  messageCount: 1,
  createdAt: date,
  lastActiveAt: date,
  generalAccess: 'none',
  ...extra,
})
const insert = async (extra: Record<string, unknown> = {}) => {
  const sessionId = uuid()

  await agentConversations().insertOne(base(sessionId, extra) as never)

  return sessionId
}
const bot = (reserved: boolean) =>
  insert({ avatar: '05-rembrandt', ...(reserved ? { reservedFromBots: true } : {}) })
const chat = () => insert({ kind: 'channel', agentSessionIds: [] })
const stored = (sessionId: string) => agentConversations().findOne({ sessionId })

/** The token a run of this conversation is started with. */
const runOf = (sessionId?: string) => signNuphosToken(owner, 600, sessionId)
const conversationToken = (sessionId: string) =>
  mintPreviewMcpToken({
    userId: owner,
    sessionId,
    teamId,
    apiOrigin: config.auth.publicBaseUrl || 'http://localhost',
  })
let person = ''
/** Every way in for an agent that is not the reserved Bot. */
let others: [string, string][] = []

async function call(bearer: string, path: string, init: { method?: string; body?: unknown } = {}) {
  const response = await app.request(path, {
    method: init.method ?? 'GET',
    headers: {
      authorization: `Bearer ${bearer}`,
      ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  })

  return { status: response.status, text: await response.text() }
}

const release = (sessionId: string) =>
  call(person, `/mexerica-reserved/bots/${sessionId}?teamId=${teamId}`, {
    method: 'PUT',
    body: { reserved: false, confirmRelease: true },
  })

async function transfer(sessionId?: string) {
  const _id = new ObjectId()
  const common = { teamId: new ObjectId(teamId), createdAt: date, storageProvider: 's3' }
  const expiresAt = new Date(Date.now() + 3_600_000)

  await fileTransferGroups().insertOne({
    _id,
    ...common,
    userId: owner,
    ...(sessionId ? { sessionId } : {}),
    direction: 'download',
    status: 'ready',
    expiresAt,
  } as never)
  await fileTransferItems().insertOne({
    _id: new ObjectId(),
    groupId: _id,
    ...common,
    fileName: 'a.txt',
    relPath: 'a.txt',
    declaredSize: 1,
    contentType: null,
    bucket: 'b',
    region: 'r',
    objectKey: 'k',
    status: 'ready',
    expiresAt,
  } as never)

  return _id.toHexString()
}

async function journal(sessionId: string) {
  await db()
    .collection(JOURNAL_COLLECTION)
    .insertOne({
      sessionId,
      v: 1,
      eventId: uuid(),
      seq: 1,
      ts: new Date().toISOString(),
      type: 'user_message',
      actor: { userId: owner, teamId },
      session: {
        conversationId: sessionId,
        requestId: null,
        streamId: null,
        toolCallId: null,
        modelId: null,
      },
      payload: { text: 'private words' },
      payloadHash: '',
      prevHash: '',
      entryHash: '',
    })
}

describe('the line around a reserved Bot, met with real credentials (MEP-1574)', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    await agentConversations().createIndex({ sessionId: 1 }, { unique: true })
    await users().insertOne({
      _id: new ObjectId(owner),
      name: 'Example',
      username: owner,
      email: `${owner}@example.invalid`,
      language: 'en',
      avatarURL: '',
      createdAt: date,
      updatedAt: date,
    })
    for (const one of [teamId, calmTeam])
      await teams().insertOne({
        _id: new ObjectId(one),
        name: 'Test',
        avatarUrl: '',
        ownerID: new ObjectId(owner),
        contactEmails: [],
        createdAt: date,
        updatedAt: date,
        members: [{ userId: new ObjectId(owner), role: 'ADMINISTRATOR', joinedAt: date }],
      })
    await agentConversations().insertMany([
      base(secret, { avatar: '05-rembrandt', reservedFromBots: true, title: 'Diary' }),
      base(secretChild, { parentSessionId: secret }),
      base(plain, { avatar: '05-rembrandt', title: 'Plain' }),
      base(plainChild, { parentSessionId: plain }),
      ...calmChain.map((sessionId, index) =>
        base(sessionId, {
          teamId: calmTeam,
          ...(index ? { parentSessionId: calmChain[index - 1] } : {}),
        }),
      ),
    ] as never)
    person = await createUserSession(owner)
    others = [
      ["another conversation's run", runOf(plainChild)],
      ['a run that names no conversation', runOf()],
      ['a conversation\u2019s token', await conversationToken(plain)],
      [
        'an agent token',
        (await mintCliToken({ kind: 'agent', userId: owner, teamId, name: 'A' })).token,
      ],
    ]
  })

  afterAll(async () => {
    await agentConversations().deleteMany({ teamId: { $in: [teamId, calmTeam] } })
    await fileTransferGroups().deleteMany({ teamId: new ObjectId(teamId) })
    await fileTransferItems().deleteMany({ teamId: new ObjectId(teamId) })
    await db().collection(JOURNAL_COLLECTION).deleteMany({ 'actor.teamId': teamId })
    await cliTokens().deleteMany({ userId: owner })
    await userSessions().deleteMany({ userId: owner })
    await users().deleteMany({ _id: new ObjectId(owner) })
    await teams().deleteMany({ _id: { $in: [new ObjectId(teamId), new ObjectId(calmTeam)] } })
    await closeDb()
  })

  describe('runtime sessions and file transfers', () => {
    test('a group is found by the conversation it belongs to, not by its own id', async () => {
      const group = await transfer(secretChild)
      const free = await transfer(plainChild)
      const at = (one: string) => `/teams/${teamId}/file-transfers/${one}`

      // A conversation's token has no route to a group by its id at all.
      expect((await call(await conversationToken(plain), at(free))).status).toBe(403)
      for (const [who, bearer] of others.filter(
        ([name]) => !name.includes('conversation\u2019s token'),
      )) {
        expect([who, (await call(bearer, at(group))).status]).toEqual([who, 404])
        expect([who, (await call(bearer, `${at(group)}/download`)).status]).toEqual([who, 404])
        for (const verb of ['finalize', 'delivered'])
          expect([
            who,
            (await call(bearer, `${at(group)}/${verb}`, { method: 'POST', body: {} })).status,
          ]).toEqual([who, 404])
        expect([who, (await call(bearer, at(free))).status]).toEqual([who, 200])
      }
      for (const bearer of [person, runOf(secret), runOf(secretChild)])
        expect((await call(bearer, at(group))).status).toBe(200)
    })

    test('the list of a person’s files leaves out what is inside, for an agent only', async () => {
      const group = await transfer(secretChild)
      const path = `/teams/${teamId}/file-transfers/downloads`

      expect((await call(runOf(plainChild), path)).text).not.toContain(group)
      expect((await call(runOf(), path)).text).not.toContain(group)
      expect((await call(runOf(secret), path)).text).toContain(group)
      expect((await call(person, path)).text).toContain(group)
    })

    test('the runtime routes of a session open to its own side only, its file cards included', async () => {
      const group = await transfer(secretChild)
      const root = `/agent-sessions/${secretChild}/teams/${teamId}/file-transfers`

      for (const [who, bearer] of others)
        for (const path of [`${root}/downloads`, `${root}/${group}`])
          expect([who, (await call(bearer, path)).status]).toEqual([who, 403])
      for (const bearer of [person, runOf(secretChild), await conversationToken(secretChild)]) {
        const cards = await call(bearer, `${root}/downloads`)

        expect(cards.status).toBe(200)
        expect(cards.text).toContain(group)
      }
    })
  })

  describe('the audit trail', () => {
    test('a session, the lists and the export hold nothing of a reserved conversation for another agent', async () => {
      await journal(secretChild)
      await journal(plainChild)
      const lists = [
        `/agent-journal?teamId=${teamId}`,
        `/agent-journal?teamId=${teamId}&view=events`,
        `/agent-journal?teamId=${teamId}&scope=team&view=events`,
        `/agent-journal/export?teamId=${teamId}&scope=team`,
      ]

      for (const [who, bearer] of others.filter(([name]) => !name.endsWith('token'))) {
        expect([who, (await call(bearer, `/agent-journal/${secretChild}`)).status]).toEqual([
          who,
          404,
        ])
        for (const path of lists) {
          const { status, text } = await call(bearer, path)

          expect([path, status]).toEqual([path, 200])
          expect(text).toContain(plainChild)
          expect(text).not.toContain(secretChild)
        }
      }
      for (const bearer of [person, runOf(secretChild)]) {
        expect((await call(bearer, `/agent-journal/${secretChild}`)).status).toBe(200)
        for (const path of lists) expect((await call(bearer, path)).text).toContain(secretChild)
      }
    })
  })

  describe('a link that ends', () => {
    test('what was said in a chat stays reserved after the Bot leaves it, until its owner releases it', async () => {
      const [room, reserved, other] = [await chat(), await bot(true), await bot(false)]
      const read = async (bearer: string) =>
        (await call(bearer, `/agent/conversations/${room}?teamId=${teamId}`)).status

      await addChannelAgent(room, reserved, owner)
      await removeChannelAgent(room, reserved)
      expect((await stored(room))?.agentSessionIds).toEqual([])
      expect(await reservedRootOf(room)).toBe(reserved)
      expect(await read(runOf(other))).toBe(404)
      expect(await read(runOf(reserved))).toBe(200)
      expect(await read(person)).toBe(200)
      await expect(addChannelAgent(room, other, owner)).rejects.toMatchObject({
        code: 'reserved_bot_group',
      })

      expect((await release(reserved)).status).toBe(200)
      expect(await read(runOf(other))).toBe(200)
      await addChannelAgent(room, other, owner)
      expect((await stored(room))?.agentSessionIds).toEqual([other])
    })

    test('a Bot that was deleted did not release anything', async () => {
      const [room, reserved, other] = [await chat(), await bot(true), await bot(false)]

      await addChannelAgent(room, reserved, owner)
      await removeChannelAgent(room, reserved)
      await agentConversations().deleteOne({ sessionId: reserved })
      expect(
        (await call(runOf(other), `/agent/conversations/${room}?teamId=${teamId}`)).status,
      ).toBe(404)
    })

    test('entering and leaving at once with another Bot never leaves both, nor an open history', async () => {
      for (let round = 0; round < 10; round++) {
        const [room, reserved, other] = [await chat(), await bot(true), await bot(false)]

        await addChannelAgent(room, reserved, owner)
        await Promise.allSettled([
          removeChannelAgent(room, reserved),
          addChannelAgent(room, other, owner),
        ])
        expect((await stored(room))?.agentSessionIds).toEqual([])
        expect(await reservedRootOf(room)).toBe(reserved)
      }
    })

    test('a subscription opened before the Bot came in ends when it does', async () => {
      const [room, reserved, other] = [await chat(), await bot(true), await bot(false)]
      const open = await app.request(`/mcp?session_id=${room}`, {
        headers: { authorization: `Bearer ${runOf(other)}`, accept: 'text/event-stream' },
      })

      expect(open.status).toBe(200)
      await addChannelAgent(room, reserved, owner)
      await agentConversations().updateOne({ sessionId: room }, { $set: { messageCount: 77 } })
      const heard = await open.text()

      expect(heard).toContain('"message_count":1')
      expect(heard).toContain('access_revoked')
      expect(heard).not.toContain('"message_count":77')
    }, 15_000)

    test('a sub-agent moved out by its owner takes the boundary along until the Bot is released', async () => {
      const reserved = await bot(true)
      const child = await insert({ parentSessionId: reserved })
      const path = `/agent/conversations/${child}/parent?teamId=${teamId}`

      expect((await call(person, path, { method: 'DELETE' })).status).toBe(200)
      expect((await stored(child))?.parentSessionId).toBeUndefined()
      expect(await reservedRootOf(child)).toBe(reserved)
      expect((await reservedViewFor(teamId, plain)).hide).toContain(child)
      await release(reserved)
      expect(await reservedRootOf(child)).toBeNull()
    })
  })

  describe('changing a parent over REST', () => {
    const put = (bearer: string, child: string, parentSessionId: string, type: string) =>
      app.request(`/agent/conversations/${child}/parent?teamId=${teamId}`, {
        method: 'PUT',
        headers: { authorization: `Bearer ${bearer}`, 'content-type': type },
        body: JSON.stringify({ parentSessionId }),
      })

    test('the parent the write resolves is checked, however the body is labelled', async () => {
      const child = await insert({ parentSessionId: plain })

      for (const bearer of [runOf(plain), runOf()])
        for (const type of ['application/json', 'text/plain'])
          expect((await put(bearer, child, secret, type)).status).toBe(404)
      expect((await stored(child))?.parentSessionId).toBe(plain)
      const other = await insert({ avatar: '05-rembrandt' })

      expect((await put(runOf(plain), child, other, 'text/plain')).status).toBe(200)
      expect((await stored(child))?.parentSessionId).toBe(other)
    })

    test('the reserved Bot moves its own inside, and nothing across the line', async () => {
      const child = await insert({ parentSessionId: secret })

      expect((await put(runOf(secret), child, plain, 'text/plain')).status).toBe(404)
      expect((await put(runOf(secret), child, secretChild, 'text/plain')).status).toBe(200)
      expect((await stored(child))?.parentSessionId).toBe(secretChild)
    })
  })

  describe('the reserved Bot at work', () => {
    test("with its run's own token it opens itself, its sub-agents, its lists and its memories", async () => {
      const query = `teamId=${teamId}`

      for (const bearer of [runOf(secret), runOf(secretChild)]) {
        for (const path of [
          `/agent/conversations/${secret}?${query}`,
          `/agent/conversations/${secretChild}?${query}`,
          `/agent/conversations/${secretChild}/messages?before=5&${query}`,
          `/agent/memories/ingest/${secretChild}?${query}`,
          `/agent/memories/attribution/${secretChild}?${query}`,
        ])
          expect([path, (await call(bearer, path)).status]).toEqual([path, 200])
        const files = await call(
          bearer,
          `/teams/${teamId}/agent-runtimes/rt/files?sessionId=${secretChild}`,
        )

        expect(files.text).not.toContain('Conversation not found')
      }
      const list = `/agent/conversations?${query}&parentSessionId=${secret}`

      expect((await call(runOf(secret), list)).text).toContain(secretChild)
      expect((await call(runOf(plain), list)).text).not.toContain(secretChild)
    })

    test('over MCP it checks its own sub-agent, and another run does not', async () => {
      const check = async (bearer: string) =>
        (
          await call(bearer, '/mcp', {
            method: 'POST',
            body: {
              jsonrpc: '2.0',
              id: 1,
              method: 'tools/call',
              params: { name: 'nuphos_check', arguments: { session_id: secretChild } },
            },
          })
        ).text

      expect(await check(runOf(secret))).toContain(secretChild)
      expect(await check(runOf(plain))).toContain('not found')
      expect(await check(runOf())).toContain('not found')
    })

    test('a turn another agent asks for does not carry what was hidden from that agent', () => {
      runWithHiddenSessions(new Set([secret]), () => {
        expect(isHiddenSession(secret)).toBe(true)
        outsideHiddenSessions(() => {
          expect(isHiddenSession(secret)).toBe(false)
        })
        expect(isHiddenSession(secret)).toBe(true)
      })
    })
  })

  describe('a release', () => {
    test('is never undone by a confirmation made at the same time', async () => {
      for (let round = 0; round < 10; round++) {
        const reserved = await bot(true)
        const confirm = () =>
          call(person, `/mexerica-reserved/bots/${reserved}?teamId=${teamId}`, {
            method: 'PUT',
            body: { reserved: true },
          })
        const [, released] = await Promise.all([confirm(), release(reserved), confirm()])

        expect(released.status).toBe(200)
        expect((await stored(reserved))?.reservedFromBots).toBeUndefined()
      }
    })
  })

  describe('where no Bot is reserved', () => {
    test('a chain of any depth is ordinary', async () => {
      const last = calmChain.at(-1) as string

      expect(await reservedRootOf(last)).toBeNull()
      await expect(assertRoomBelow(last)).resolves.toBeUndefined()
      expect(await reservedViewFor(calmTeam, '')).toEqual({ hide: [], roots: [] })
      expect((await call(runOf(), `/agent/conversations/${last}?teamId=${calmTeam}`)).status).toBe(
        200,
      )
    })
  })

  describe('the switch', () => {
    test('is on by default, and off keeps a Bot already reserved protected', async () => {
      const before = process.env.MEXERICA_RESERVED_BOTS

      try {
        delete process.env.MEXERICA_RESERVED_BOTS
        expect(mexericaReservedBotsConfig().enabled).toBe(true)
        process.env.MEXERICA_RESERVED_BOTS = 'false'
        expect(mexericaReservedBotsConfig().enabled).toBe(false)
      } finally {
        if (before === undefined) delete process.env.MEXERICA_RESERVED_BOTS
        else process.env.MEXERICA_RESERVED_BOTS = before
      }
      const { mexericaReservedBots } = config
      const enabled = mexericaReservedBots.enabled

      try {
        mexericaReservedBots.enabled = false
        expect(
          (await call(runOf(plain), `/agent/conversations/${secret}?teamId=${teamId}`)).status,
        ).toBe(404)
        expect((await call(person, `/mexerica-reserved/capabilities`)).status).toBe(404)
      } finally {
        mexericaReservedBots.enabled = enabled
      }
    })

    test('an agent’s unread count leaves out what is inside', async () => {
      const unread = await insert({ parentSessionId: secret, watcherIds: [owner], activitySeq: 2 })
      const count = () => countUnreadConversations(owner, teamId)
      const all = await count()

      expect(await runWithHiddenSessions(new Set([unread]), count)).toBe(all - 1)
    })
  })
})
