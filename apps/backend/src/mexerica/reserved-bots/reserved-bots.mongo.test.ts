import { mkdir, mkdtemp, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { getConversationTranscriptForAgent } from '@/lib/agent/db'
import { addChannelAgent } from '@/lib/agent/db/bot-membership'
import { getConversations } from '@/lib/agent/db/conversations-list'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import {
  createMemoryRecord,
  getMemoryRecord,
  searchMemoryRecords,
} from '@/lib/agent/memory-native/store'
import { setupTeamMemoryIndexes } from '@/lib/agent/memory-native/store/indexes'
import { agentMemories } from '@/lib/agent/memory-native/store/shared'
import { createSaveMemoryTool } from '@/lib/agent/memory-native/tools-save'
import { MEXERIQUINHA_BASE } from '@/lib/agent/mexeriquinhas'
import { authorizeThreadDelivery, setAgentThreadParent } from '@/lib/agent/thread-bridge'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { signNuphosToken } from '@/lib/identity/auth'
import { cliTokens, mintCliToken } from '@/lib/identity/cli-tokens'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { botAccess } from '@/mexerica/bot-storage/access'
import { permissionAfterPluginRead } from '@/mexerica/plugins/turn-guard'
import { requireAuth } from '@/middleware/auth'
import { refuseAgentIntoReserved } from '@/routes/agent/reserved-guard'
import { withoutReservedSessions } from '@/routes/mcp/reserved'
import { createReservedBotRoutes } from '@/routes/mexerica-reserved'

import {
  isReserved,
  observerMayReach,
  reservedBoundaries,
  reservedRootOf,
  reservedViewFor,
  sameBoundary,
} from './boundary'
import { overlappingFolders } from './folders'
import { groupsWithOtherBots, guardReservedJoin } from './groups'
import { reservedMemoryGate } from './memory'
import {
  OINCOGNITO_NAME,
  oincognitoInstructions,
  oincognitoSessionId,
  provisionOIncognito,
} from './oincognito'
import { SHARE_TEXT_MAX } from './share'
import { reservedStub } from './stub'
import { threadShareGate } from './threads'
import { RESERVED_ALLOWED_TOOLS, refuseReservedExecution, reservedToolModules } from './tools'

import type { ShareDeps } from './share'
import type { McpCallContext } from '@/routes/mcp/types'

const id = () => new ObjectId().toHexString()
const uuid = () => crypto.randomUUID()
const owner = id()
const teamId = id()
const date = new Date()

const secret = uuid()
const secretChild = uuid()
const secretGrandchild = uuid()
const secretChat = uuid()
const plain = uuid()
const plainChild = uuid()
const mixedChat = uuid()
const publicBot = uuid()
let token: string
let scratch = ''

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

const approves: ShareDeps = { ask: async () => 'approved', language: async () => 'pt-BR' }
const refuses: ShareDeps = { ask: async () => 'rejected', language: async () => null }
const silent: ShareDeps = { ask: async () => 'unanswered', language: async () => null }
const asked: string[] = []
const recording: ShareDeps = {
  ask: async (_ctx, line) => {
    asked.push(line)

    return 'approved'
  },
  language: async () => 'pt-BR',
}

describe('reserved Bots (MEP-1574)', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    await agentConversations().createIndex({ sessionId: 1 }, { unique: true })
    await setupTeamMemoryIndexes()
    scratch = await mkdtemp(join(tmpdir(), 'reserved-'))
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
    await teams().insertOne({
      _id: new ObjectId(teamId),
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
      base(secretGrandchild, { parentSessionId: secretChild }),
      base(secretChat, { kind: 'channel', agentSessionIds: [secret] }),
      base(plain, { avatar: '05-rembrandt', title: 'Plain' }),
      base(plainChild, { parentSessionId: plain }),
      base(mixedChat, { kind: 'channel', agentSessionIds: [plain] }),
      base(publicBot, { avatar: '05-rembrandt', public: true }),
    ] as never)
    await agentMessages().insertOne({
      sessionId: secret,
      userId: owner,
      role: 'user',
      messageId: 'm1',
      index: 0,
      parts: [{ type: 'text', text: 'private words' }],
      createdAt: date,
      updatedAt: date,
    } as never)
    token = await createUserSession(owner)
  })

  afterAll(async () => {
    if (!token) return
    await agentMessages().deleteMany({ userId: owner })
    await agentConversations().deleteMany({ teamId })
    await userSessions().deleteMany({ userId: owner })
    await users().deleteMany({ _id: new ObjectId(owner) })
    await teams().deleteMany({ _id: new ObjectId(teamId) })
    await rm(scratch, { recursive: true, force: true })
    await closeDb()
  })

  describe('the boundary', () => {
    test('covers the Bot, its sub-agents at any depth, and chats it is a member of', async () => {
      for (const inside of [secret, secretChild, secretGrandchild, secretChat])
        expect(await reservedRootOf(inside)).toBe(secret)
      for (const outside of [plain, plainChild, mixedChat, publicBot, uuid(), ''])
        expect(await reservedRootOf(outside)).toBeNull()
      expect(isReserved({ reservedFromBots: true })).toBe(true)
      expect(isReserved({})).toBe(false)
      expect(isReserved(null)).toBe(false)
    })

    test('another Bot, an unknown agent and its own sub-agent: only the Bot itself and below reach in', async () => {
      expect(await observerMayReach(plain, secret)).toBe(false)
      expect(await observerMayReach(plainChild, secretGrandchild)).toBe(false)
      expect(await observerMayReach('', secret)).toBe(false)
      expect(await observerMayReach(secretChild, secret)).toBe(true)
      expect(await observerMayReach(secret, secretGrandchild)).toBe(true)
      expect(await observerMayReach(secret, plain)).toBe(true)
      expect(await observerMayReach(plain, plainChild)).toBe(true)
      expect(await observerMayReach(null, secret)).toBe(true)
    })

    test('acting on another thread needs one boundary on both sides', async () => {
      expect(await sameBoundary(secret, secretChild)).toBe(true)
      expect(await sameBoundary(plain, plainChild)).toBe(true)
      expect(await sameBoundary(plain, secretChild)).toBe(false)
      expect(await sameBoundary(secret, plain)).toBe(false)
    })

    test('a loop in the parents ends instead of hanging', async () => {
      const a = uuid()
      const b = uuid()

      await agentConversations().insertMany([
        base(a, { parentSessionId: b }),
        base(b, { parentSessionId: a }),
      ] as never)
      expect(await reservedRootOf(a)).toBeNull()
    })

    test('the view of another Bot hides the inside and keeps the Bot as a stub row', async () => {
      const view = await reservedViewFor(teamId, plain)

      expect(view.roots).toEqual([secret])
      expect(new Set(view.hide)).toEqual(new Set([secretChild, secretGrandchild, secretChat]))
      expect(await reservedViewFor(teamId, secretChild)).toEqual({ hide: [], roots: [] })
      expect((await reservedBoundaries(teamId)).get(secret)?.has(secretGrandchild)).toBe(true)
    })

    test('the instructions and the config of the Bot never reach another Bot through the stub', () => {
      const doc = {
        title: 'Diary',
        avatar: 'a face of its own',
        instructions: 'private instructions',
        botSelf: { about: 'private' },
        userId: owner,
        teamId,
        reservedFromBots: true,
      }

      expect(JSON.stringify(reservedStub(doc))).not.toContain('private')
      expect(JSON.stringify(reservedStub(doc))).not.toContain(owner)
    })

    test('the stub says only the name, the role and that it is reserved', () => {
      const role = MEXERIQUINHA_BASE

      expect(reservedStub({ title: 'Diary', avatar: role })).toEqual({
        title: 'Diary',
        is_bot: true,
        reserved: true,
        role,
      })
      expect(reservedStub({ title: 'Diary', avatar: 'a face of its own' })).not.toHaveProperty(
        'role',
      )
      expect(
        Object.keys(reservedStub({ title: 'Diary' })).sort((a, b) => a.localeCompare(b)),
      ).toEqual(['is_bot', 'reserved', 'title'])
    })
  })

  describe('conversations', () => {
    const listFor = async (observer: string, search?: string) =>
      (
        await getConversations(owner, {
          teamId,
          scope: 'mine',
          limit: 100,
          reservedFrom: observer,
          ...(search ? { search } : {}),
        } as never)
      ).conversations.map((c) => c.sessionId)

    test('another Bot lists the reserved Bot as a row, never what is inside, never by a search', async () => {
      const seen = await listFor(plain)

      expect(seen).toContain(secret)
      for (const hidden of [secretChild, secretGrandchild, secretChat])
        expect(seen).not.toContain(hidden)
      expect(await listFor(plain, 'Diary')).not.toContain(secret)
    })

    test('the reserved Bot sees its own inside, and a person (no observer) sees all', async () => {
      const own = await listFor(secret)
      const person = new Set(
        (
          await getConversations(owner, { teamId, scope: 'mine', limit: 100 } as never)
        ).conversations.map((c) => c.sessionId),
      )
      const inside = [secretChild, secretGrandchild, secretChat].filter((s) => person.has(s))

      expect(inside.length).toBeGreaterThan(0)
      expect(own).toContain(secret)
      for (const listed of inside) expect(own).toContain(listed)
      for (const listed of inside) expect(await listFor(plain)).not.toContain(listed)
    })

    test('counts and pages follow the same filter', async () => {
      const page = await getConversations(owner, {
        teamId,
        scope: 'mine',
        limit: 2,
        reservedFrom: plain,
      } as never)

      expect(page.conversations.every((c) => !c.reservedFromBots || c.sessionId === secret)).toBe(
        true,
      )
      const everything = await listFor(plain)

      expect(
        everything.filter((s) => [secretChild, secretGrandchild].includes(s as typeof secretChild)),
      ).toEqual([])
    })

    test('a transcript opens for the Bot itself and its owner, and not for another Bot', async () => {
      const read = (requestingSessionId?: string) =>
        getConversationTranscriptForAgent(owner, {
          teamId,
          sessionId: secret,
          ...(requestingSessionId === undefined ? {} : { requestingSessionId }),
        })

      expect(await read(plain)).toBeNull()
      expect(await read('')).toBeNull()
      expect((await read(secretChild))?.lines.join('\n')).toContain('private words')
      expect((await read())?.lines.join('\n')).toContain('private words')
    })
  })

  describe('threads between Bots', () => {
    const actor = (sessionId: string) => ({ userId: owner, teamId, sessionId, locale: 'pt-BR' })

    test('nothing reaches into a reserved Bot, with or without an approval', async () => {
      await expect(
        authorizeThreadDelivery({ ...actor(plain), targetSessionId: secret }),
      ).rejects.toThrow()
      await expect(
        authorizeThreadDelivery({
          ...actor(plain),
          targetSessionId: secretChild,
          shareApproved: true,
        }),
      ).rejects.toThrow()
    })

    test('nothing leaves a reserved Bot unless its owner approved the message', async () => {
      await expect(
        authorizeThreadDelivery({ ...actor(secret), targetSessionId: plain }),
      ).rejects.toThrow()
      await expect(
        authorizeThreadDelivery({ ...actor(secret), targetSessionId: plain, shareApproved: true }),
      ).resolves.toBeDefined()
    })

    test('inside its boundary a Bot messages its sub-agent freely', async () => {
      await expect(
        authorizeThreadDelivery({ ...actor(secret), targetSessionId: secretChild }),
      ).resolves.toBeDefined()
      await expect(
        authorizeThreadDelivery({ ...actor(plain), targetSessionId: plainChild }),
      ).resolves.toBeDefined()
    })

    test('a Bot does not reparent a thread across the line', async () => {
      await expect(setAgentThreadParent(actor(plain), plainChild, secret)).rejects.toThrow()
      await expect(setAgentThreadParent(actor(plain), secretChild, null)).rejects.toThrow()
    })

    test('a reserved Bot does not reparent anything, so its sub-agent never leaves the boundary', async () => {
      await expect(setAgentThreadParent(actor(secret), secretChild, null)).rejects.toThrow()
      await expect(setAgentThreadParent(actor(secret), secretGrandchild, plain)).rejects.toThrow()
      await expect(
        setAgentThreadParent(actor(secretChild), secretGrandchild, null),
      ).rejects.toThrow()
      expect(await reservedRootOf(secretChild)).toBe(secret)
      expect(await reservedRootOf(secretGrandchild)).toBe(secret)
      expect(RESERVED_ALLOWED_TOOLS.has('set_thread_parent')).toBe(false)
    })

    test('an ordinary Bot still reparents its own threads', async () => {
      await expect(setAgentThreadParent(actor(plain), plainChild, null)).resolves.toBeDefined()
      await expect(setAgentThreadParent(actor(plain), plainChild, plain)).resolves.toBeDefined()
    })

    test('a message that leaves asks its owner for exactly that text; refusal or silence sends nothing', async () => {
      const ctx = { userId: owner, sessionId: secret }

      expect(await threadShareGate(ctx, plain, 'hello', refuses)).toHaveProperty('refusal')
      expect(await threadShareGate(ctx, plain, 'hello', silent)).toHaveProperty('refusal')
      expect(
        await threadShareGate(ctx, plain, 'x'.repeat(SHARE_TEXT_MAX + 1), approves),
      ).toHaveProperty('refusal')
      asked.length = 0
      expect(await threadShareGate(ctx, plain, 'hello team', recording)).toEqual({ approved: true })
      expect(asked).toHaveLength(1)
      expect(asked[0]).toContain('hello team')
      expect(asked[0]).toContain('Diary')
    })

    test('a message inside the boundary, or between ordinary Bots, asks nothing', async () => {
      asked.length = 0
      expect(
        await threadShareGate({ userId: owner, sessionId: secret }, secretChild, 'hi', recording),
      ).toEqual({})
      expect(
        await threadShareGate({ userId: owner, sessionId: plain }, plainChild, 'hi', recording),
      ).toEqual({})
      expect(
        await threadShareGate({ userId: owner, sessionId: plain }, secret, 'hi', recording),
      ).toEqual({})
      expect(asked).toHaveLength(0)
    })
  })

  describe('memory', () => {
    const input = { scope: 'personal' as const, text: 'a thing' }

    test('an ordinary Bot is left alone', async () => {
      expect(await reservedMemoryGate({ userId: owner, conversationId: plain, input })).toEqual({})
    })

    test('a reserved Bot saves personal memories bound to itself', async () => {
      expect(await reservedMemoryGate({ userId: owner, conversationId: secret, input })).toEqual({
        restrictedToSessionId: secret,
      })
    })

    test('its sub-agent saves nothing', async () => {
      const result = await reservedMemoryGate({ userId: owner, conversationId: secretChild, input })

      expect(result.refusal).toBeTruthy()
    })

    test('a shared team memory runs only after approval of the exact text', async () => {
      const team = { scope: 'team' as const, text: 'for everyone' }

      expect(
        (await reservedMemoryGate({ userId: owner, conversationId: secret, input: team }, refuses))
          .refusal,
      ).toBeTruthy()
      expect(
        (await reservedMemoryGate({ userId: owner, conversationId: secret, input: team }, silent))
          .refusal,
      ).toBeTruthy()
      expect(
        (
          await reservedMemoryGate(
            { userId: owner, conversationId: secret, input: { scope: 'team', gene: {} } },
            approves,
          )
        ).refusal,
      ).toBeTruthy()
      expect(
        await reservedMemoryGate({ userId: owner, conversationId: secret, input: team }, approves),
      ).toEqual({})
    })

    test('the card shows everything a shared record puts out: hook, text, search words, categories', async () => {
      asked.length = 0
      const team = {
        scope: 'team' as const,
        text: 'for everyone',
        title: 'Hook line',
        keywords: ['alpha', 'beta'],
        tags: ['ops'],
      }

      expect(
        await reservedMemoryGate({ userId: owner, conversationId: secret, input: team }, recording),
      ).toEqual({})
      expect(asked).toHaveLength(1)
      for (const part of ['Hook line', 'for everyone', '#alpha', '#beta', 'ops'])
        expect(asked[0]).toContain(part)
    })

    test('a shared record never replaces an earlier one, and a private one replaces only its own', async () => {
      const own = await createMemoryRecord({
        scope: 'personal',
        ownerUserId: owner,
        teamId,
        type: 'fact',
        text: 'Its own note',
        title: 'own',
        keywords: ['own'],
        source: 'save_memory',
        conversationId: secret,
        restrictedToSessionId: secret,
      })
      const other = await createMemoryRecord({
        scope: 'personal',
        ownerUserId: owner,
        teamId,
        type: 'fact',
        text: 'A note of the owner',
        title: 'other',
        keywords: ['other'],
        source: 'save_memory',
        conversationId: plain,
      })

      if (!own.ok || !other.ok) throw new Error('setup')
      const save = (input: Record<string, unknown>) =>
        createSaveMemoryTool({ userId: owner, teamId, conversationId: secret }).execute(
          {
            label: 'x',
            tags: [],
            keywords: [],
            type: 'fact',
            title: 'x',
            text: 'x',
            ...input,
          } as never,
          {} as never,
        ) as Promise<{ ok: boolean; error?: string }>

      expect((await save({ scope: 'team', supersedes: own.memoryId })).ok).toBe(false)
      expect((await save({ scope: 'personal', supersedes: other.memoryId })).ok).toBe(false)
      expect((await save({ scope: 'personal', supersedes: 'not-an-id' })).ok).toBe(false)
      expect(
        await agentMemories().countDocuments({
          _id: { $in: [own, other].map((r) => new ObjectId(r.memoryId)) },
          disabledAt: { $exists: false },
        }),
      ).toBe(2)
      expect((await save({ scope: 'personal', supersedes: own.memoryId })).ok).toBe(true)
      expect(
        await agentMemories().countDocuments({
          _id: new ObjectId(own.memoryId),
          disabledAt: { $exists: false },
        }),
      ).toBe(0)
      await agentMemories().deleteMany({ ownerUserId: owner })
    })
  })

  describe('what a reserved Bot remembers', () => {
    const word = 'zanzibarquartz'

    test('a memory it saved is found by that Bot and by no other Bot, nor by a search with no Bot', async () => {
      const saved = await createMemoryRecord({
        scope: 'personal',
        ownerUserId: owner,
        teamId,
        type: 'fact',
        text: `The ${word} note`,
        title: word,
        keywords: [word],
        source: 'save_memory',
        conversationId: secret,
        restrictedToSessionId: secret,
      })

      expect(saved.ok).toBe(true)
      const find = async (sessionId?: string) =>
        (await searchMemoryRecords(owner, teamId, word, 8, { scope: 'personal', sessionId })).length

      expect(await find(secret)).toBe(1)
      expect(await find(plain)).toBe(0)
      expect(await find(secretChild)).toBe(0)
      expect(await find()).toBe(0)
      await agentMemories().deleteMany({ ownerUserId: owner })
    })

    test('a memory it saved before it was reserved is hidden from other Bots by the line, not by a mark', async () => {
      const kept = await createMemoryRecord({
        scope: 'personal',
        ownerUserId: owner,
        teamId,
        type: 'fact',
        text: `Old ${word} entry`,
        title: word,
        keywords: [word],
        source: 'save_memory',
        conversationId: secret,
      })
      const fromChild = await createMemoryRecord({
        scope: 'personal',
        ownerUserId: owner,
        teamId,
        type: 'fact',
        text: `Below ${word} entry`,
        title: `${word} below`,
        keywords: [word],
        source: 'save_memory',
        conversationId: secretChild,
      })
      const ordinary = await createMemoryRecord({
        scope: 'personal',
        ownerUserId: owner,
        teamId,
        type: 'fact',
        text: `Ordinary ${word} entry`,
        title: `${word} ordinary`,
        keywords: [word],
        source: 'save_memory',
        conversationId: plain,
      })

      if (!kept.ok || !fromChild.ok || !ordinary.ok) throw new Error('setup')
      const find = async (sessionId?: string) =>
        (await searchMemoryRecords(owner, teamId, word, 8, { scope: 'personal', sessionId })).length

      expect(await find(secret)).toBe(3)
      expect(await find(secretChild)).toBe(3)
      expect(await find(plain)).toBe(1)
      expect(await find(plainChild)).toBe(1)
      expect(await find()).toBe(3)
      expect(await getMemoryRecord(kept.memoryId, owner, teamId, secret)).not.toBeNull()
      expect(await getMemoryRecord(kept.memoryId, owner, teamId, plain)).toBeNull()
      expect(await getMemoryRecord(fromChild.memoryId, owner, teamId, plain)).toBeNull()
      expect(await getMemoryRecord(ordinary.memoryId, owner, teamId, plain)).not.toBeNull()
      expect(await agentMemories().countDocuments({ restrictedToSessionId: secret })).toBe(0)
      await agentMemories().deleteMany({ ownerUserId: owner })
    })

    test('a restricted memory cannot be written from another conversation', async () => {
      const refused = await createMemoryRecord({
        scope: 'personal',
        ownerUserId: owner,
        teamId,
        type: 'fact',
        text: 'Not mine',
        source: 'save_memory',
        conversationId: plain,
        restrictedToSessionId: secret,
      })

      expect(refused.ok).toBe(false)
    })
  })

  describe('chats with other Bots', () => {
    test('a reserved Bot does not join a chat that holds another Bot, nor the reverse', async () => {
      await expect(guardReservedJoin(mixedChat, secret)).rejects.toMatchObject({
        code: 'reserved_bot_group',
      })
      await expect(guardReservedJoin(secretChat, plain)).rejects.toMatchObject({
        code: 'reserved_bot_group',
      })
      await expect(guardReservedJoin(secretChat, secret)).resolves.toBeUndefined()
      await expect(guardReservedJoin(mixedChat, plain)).resolves.toBeUndefined()
    })

    test('the real join refuses it too', async () => {
      await expect(addChannelAgent(mixedChat, secret, owner)).rejects.toMatchObject({
        code: 'reserved_bot_group',
      })
    })

    test('chats where a Bot sits beside another Bot are the ones to clear before reserving', async () => {
      const crowded = uuid()
      const other = uuid()

      await agentConversations().insertOne(
        base(crowded, { kind: 'channel', agentSessionIds: [other, plainChild] }) as never,
      )
      expect(await groupsWithOtherBots(other)).toEqual([crowded])
      expect(await groupsWithOtherBots(secret)).toEqual([])
    })
  })

  describe('folders', () => {
    test("a folder inside, around, or through a link to another Bot's folder overlaps", async () => {
      const mine = join(scratch, 'mine')
      const theirs = join(scratch, 'theirs')

      await mkdir(mine, { recursive: true })
      await mkdir(join(theirs, 'deep'), { recursive: true })
      await symlink(join(theirs, 'deep'), join(scratch, 'door'))
      const a = uuid()
      const b = uuid()
      const c = uuid()

      await agentConversations().insertMany([
        base(a, { workspace: { path: theirs } }),
        base(b, { workspace: { path: join(scratch, 'elsewhere') } }),
        base(c, { workspace: { path: join(scratch, 'door') } }),
      ] as never)
      const clashes = await overlappingFolders(uuid(), teamId, theirs)

      expect(clashes).toContain(a)
      expect(clashes).toContain(c)
      expect(clashes).not.toContain(b)
      expect(await overlappingFolders(uuid(), teamId, join(scratch, 'door'))).toContain(a)
      expect(await overlappingFolders(uuid(), teamId, mine)).not.toContain(a)
      expect(await overlappingFolders(a, teamId, theirs)).not.toContain(a)
    })

    test('its own sub-agents sharing its folder do not count', async () => {
      const bot = uuid()
      const sub = uuid()
      const path = join(scratch, 'own')

      await agentConversations().insertMany([
        base(bot, { workspace: { path } }),
        base(sub, { workspace: { path }, parentSessionId: bot }),
      ] as never)
      expect(await overlappingFolders(bot, teamId, path)).not.toContain(sub)
    })
  })

  describe('tools', () => {
    test('the allow-list holds no shell, network, file, computer, connector or shared authoring tool', () => {
      for (const name of [
        'bash',
        'shell',
        'exec',
        'web_fetch',
        'web_search',
        'read_file',
        'write_file',
        'computer_use',
        'run_command',
        'send_email',
        'create_skill',
        'memory_search',
      ])
        expect(RESERVED_ALLOWED_TOOLS.has(name)).toBe(false)
    })

    test('modules offered to a reserved Bot lose every definition and handler off the list', () => {
      const ok = async () => ({ content: [] })
      const modules = [
        {
          definitions: [{ name: 'save_memory' }, { name: 'bash' }],
          handlers: () => ({ save_memory: ok, bash: ok }),
        },
        { definitions: [{ name: 'web_fetch' }], handlers: () => ({ web_fetch: ok }) },
      ] as never
      const offered = reservedToolModules(modules)

      expect(offered).toHaveLength(1)
      expect(offered[0]!.definitions.map((d) => (d as { name: string }).name)).toEqual([
        'save_memory',
      ])
      expect(Object.keys(offered[0]!.handlers({} as never))).toEqual(['save_memory'])
    })
  })

  describe("the Bot's folder in storage", () => {
    const open = (agent: boolean) =>
      new Hono()
        .use('*', async (c, next) => {
          c.set('userId' as never, owner)
          if (agent) c.set('agentRun' as never, true as never)
          await next()
        })
        .get('/:sessionId', async (c) => {
          await botAccess(c as never)

          return c.json({ opened: true })
        })
        .onError(errorHandler).request

    test('an agent token opens the folder of an ordinary Bot, and not of a reserved one', async () => {
      const asAgent = open(true)
      const app = (path: string) => asAgent(`/${path}?teamId=${teamId}`)

      expect((await app(plain)).status).toBe(200)
      expect((await app(secret)).status).toBe(404)
    })

    test("its owner, a person, opens a reserved Bot's own folder", async () => {
      const asPerson = open(false)

      expect((await asPerson(`/${secret}?teamId=${teamId}`)).status).toBe(200)
    })
  })

  describe('permission requests', () => {
    const shell = {
      toolCallId: 'c1',
      title: 'Run: ls',
      kind: 'execute',
      rawInput: { command: 'ls' },
    }

    test('a reserved Bot, and what runs below it, is refused any tool off the list, even with Full Access', async () => {
      expect(await refuseReservedExecution(secret, shell as never)).toBe(true)
      expect(await refuseReservedExecution(secretGrandchild, shell as never)).toBe(true)
    })

    test('an ordinary Bot is not touched by it', async () => {
      expect(await refuseReservedExecution(plain, shell as never)).toBe(false)
    })

    const options = [
      { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
      { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
    ]
    const network = {
      toolCallId: 'c2',
      title: 'WebFetch',
      rawInput: { url: 'https://example.test' },
    }
    const throughTurnGuard = async (
      sessionId: string,
      toolCall: Record<string, unknown>,
      afterRead: boolean,
    ) => {
      const waits: string[] = []
      const outcome = await permissionAfterPluginRead(
        {
          userId: owner,
          conversationId: sessionId,
          request: { sessionId: 's', toolCall: toolCall as never, options },
          emit: () => {},
          handleTool: () => {},
        },
        {
          turnRead: async () => afterRead,
          held: async () => false,
          bridge: {
            getSessionBypass: async () => true,
            registerWait: async (args) => {
              waits.push(args.ref)

              return { ...args, waitId: 'wait', createdAt: 0 }
            },
            awaitDecision: async () => ({
              timedOut: false as const,
              decision: {
                userId: owner,
                sessionId,
                waitId: 'wait',
                resolvedAt: 1,
                payload: { decision: 'approved' },
              },
            }),
          },
        },
      )

      return { outcome, waits }
    }

    test('the turn guard refuses shell and network for a reserved Bot and what runs below it, in Full Access, before and after a plugin read', async () => {
      for (const afterRead of [false, true])
        for (const sessionId of [secret, secretChild, secretGrandchild])
          for (const call of [shell, network]) {
            const { outcome, waits } = await throughTurnGuard(sessionId, call, afterRead)

            expect(outcome).toEqual({ outcome: { outcome: 'selected', optionId: 'reject-once' } })
            expect(waits).toEqual([])
          }
    })

    test('the same call from an ordinary Bot still goes through the turn guard', async () => {
      const { outcome } = await throughTurnGuard(plain, shell, false)

      expect(outcome).toEqual({ outcome: { outcome: 'selected', optionId: 'allow-once' } })
    })
  })

  describe('the chat route', () => {
    const open = (agent: boolean) => async (sessionId: string) => {
      const app = new Hono()
        .use('*', async (c, next) => {
          if (agent) c.set('agentRun' as never, true as never)
          await next()
        })
        .post('/chat', async (c) => {
          await refuseAgentIntoReserved(c as never, sessionId)

          return c.json({ sent: true })
        })
        .onError(errorHandler)

      return (await app.request('/chat', { method: 'POST' })).status
    }

    test('an agent token never starts or resumes a turn inside a reserved boundary', async () => {
      const asAgent = open(true)

      for (const target of [secret, secretChild, secretGrandchild, secretChat])
        expect(await asAgent(target)).toBe(404)
      expect(await asAgent(plain)).toBe(200)
      expect(await asAgent(plainChild)).toBe(200)
    })

    test('a person sends to a reserved Bot as before', async () => {
      const asPerson = open(false)

      expect(await asPerson(secret)).toBe(200)
      expect(await asPerson(secretChild)).toBe(200)
    })
  })

  describe('every route that names a session', () => {
    const runToken = () => signNuphosToken(owner, 60)
    const agentToken = async (botSessionId?: string) =>
      (
        await mintCliToken({
          kind: 'agent',
          userId: owner,
          teamId,
          ...(botSessionId ? { botSessionId } : {}),
          name: 'Bot',
        })
      ).token
    const personalToken = async () =>
      (await mintCliToken({ kind: 'personal', userId: owner, name: 'CLI' })).token
    const app = new Hono()
      .use('*', requireAuth)
      .get('/agent/memories/ingest/:sessionId', (c) => c.json({ ok: true }))
      .get('/agent/memories/attribution/:sessionId', (c) => c.json({ ok: true }))
      .post('/agent/bots/:sessionId/engine', (c) => c.json({ ok: true }))
      .get('/agent/lookup', (c) => c.json({ ok: true }))
      .post('/agent/anything', async (c) =>
        c.json({ ok: true, size: (await c.req.json()).size ?? 0 }),
      )
      .get('/agent/conversations/:sessionId/channel-messages', (c) => c.json({ ok: true }))
      .post('/agent/upload', async (c) => c.json({ name: (await c.req.formData()).get('name') }))
      .onError(errorHandler)
    const call = async (
      bearer: string,
      path: string,
      init: Omit<RequestInit, 'headers'> & { headers?: Record<string, string> } = {},
    ) =>
      (
        await app.request(path, {
          ...init,
          headers: { authorization: `Bearer ${bearer}`, ...init.headers },
        })
      ).status
    const json = (body: unknown) => ({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })

    afterAll(async () => {
      await cliTokens().deleteMany({ userId: owner })
    })

    test('a path segment that follows a conversation word: the Bot engine refuses another Bot, an unbound token and a run', async () => {
      const outside = [await agentToken(), runToken()]

      for (const bearer of outside) {
        for (const target of [secret, secretChild, secretGrandchild, secretChat])
          expect(await call(bearer, `/agent/bots/${target}/engine`, { method: 'POST' })).toBe(404)
        expect(await call(bearer, `/agent/bots/${plain}/engine`, { method: 'POST' })).toBe(200)
      }
    })

    test("a Bot's own token reaches only the channels inside its own boundary", async () => {
      const channel = (target: string) => `/agent/conversations/${target}/channel-messages`

      expect(await call(await agentToken(plain), channel(secretChat))).toBe(404)
      expect(await call(await agentToken(plain), channel(mixedChat))).toBe(200)
      expect(await call(await agentToken(secret), channel(secretChat))).toBe(200)
    })

    test('a query value or a field of the body named for a conversation is held to the same line', async () => {
      const other = await agentToken()

      expect(await call(other, `/agent/lookup?session_id=${secretChild}`)).toBe(404)
      expect(await call(other, `/agent/lookup?ids=${plain},${secret}`)).toBe(404)
      expect(
        await call(other, `/agent/anything`, json({ parentSessionId: secretGrandchild })),
      ).toBe(404)
      expect(await call(other, `/agent/anything`, json({ threadIds: [plain, secretChat] }))).toBe(
        404,
      )
      expect(await call(other, `/agent/lookup?session_id=${plainChild}`)).toBe(200)
      expect(await call(other, `/agent/anything`, json({ sessionId: plainChild }))).toBe(200)
    })

    test('free text that happens to equal an id is not read as a target, and many ids are not refused for being many', async () => {
      const other = await agentToken()

      expect(await call(other, `/agent/lookup?anything=${secretChild}`)).toBe(200)
      expect(await call(other, `/agent/anything`, json({ text: secretGrandchild }))).toBe(200)
      expect(await call(other, `/agent/anything`, json({ note: [secretChat] }))).toBe(200)
      const many = Array.from({ length: 80 }, () => uuid())

      expect(await call(other, `/agent/anything`, json({ sessionIds: [...many, plain] }))).toBe(200)
      expect(await call(other, `/agent/anything`, json({ sessionIds: [...many, secret] }))).toBe(
        404,
      )
    })

    test('the Bot itself, a person and a personal token pass untouched', async () => {
      expect(await call(token, `/agent/memories/ingest/${secret}`)).toBe(200)
      expect(await call(await personalToken(), `/agent/memories/attribution/${secret}`)).toBe(200)
    })

    test('a file upload from an agent is not read as a session and still arrives whole', async () => {
      const form = new FormData()

      form.set('name', 'notes.txt')
      expect(await call(await agentToken(), '/agent/upload', { method: 'POST', body: form })).toBe(
        200,
      )
    })
  })

  describe('MCP', () => {
    const ctx = (botSessionId?: string, acts = false) =>
      ({
        cliToken: botSessionId ? { principal: { botSessionId }, kind: 'agent' } : undefined,
        actsForPerson: acts,
      }) as unknown as McpCallContext
    const handler = async () => ({ content: [{ type: 'text', text: 'opened' }] })

    test("a tool that takes a session id answers not found for another Bot's inside", async () => {
      const tools = withoutReservedSessions({ read: handler as never }, ctx(plain))
      const refused = await tools.read!({ session_id: secretChild })

      expect(JSON.stringify(refused)).toContain('Session not found')
      expect(JSON.stringify(await tools.read!({ session_id: plainChild }))).toContain('opened')
    })

    test('the Bot itself passes, and a person is untouched', async () => {
      const own = withoutReservedSessions({ read: handler as never }, ctx(secret))

      expect(JSON.stringify(await own.read!({ session_id: secretChild }))).toContain('opened')
      const person = withoutReservedSessions({ read: handler as never }, ctx())

      expect(JSON.stringify(await person.read!({ session_id: secret }))).toContain('opened')
    })
  })

  describe('OIncognito', () => {
    const makeFor =
      (userId: string) =>
      async (sessionId: string, plan: { name: string; instructions: string }) => {
        await agentConversations().insertOne(
          base(sessionId, {
            userId,
            avatar: '05-rembrandt',
            title: plan.name,
            instructions: plan.instructions,
            reservedFromBots: true,
          }) as never,
        )
      }

    test('the name is exact and the instructions exist in all 21 languages', () => {
      expect(OINCOGNITO_NAME).toBe('OIncognito')
      for (const language of [
        'en',
        'pt-BR',
        'pt-PT',
        'es',
        'es-AR',
        'fr',
        'it',
        'de',
        'pl',
        'ru',
        'uk',
        'hi',
        'bn',
        'ur',
        'gn',
        'id',
        'ja',
        'ko',
        'th',
        'zh-Hans',
        'zh-Hant',
      ])
        expect(oincognitoInstructions(language)).toContain('OIncognito')
      expect(oincognitoInstructions('xx')).toBe(oincognitoInstructions('en'))
    })

    test('asking twice returns the same Bot and creates one', async () => {
      const who = { teamId, userId: owner }
      const first = await provisionOIncognito(who, makeFor(owner))
      const second = await provisionOIncognito(who, makeFor(owner))

      expect(first).toMatchObject({ created: true, reserved: true })
      expect(second).toMatchObject({ created: false, reserved: true, sessionId: first.sessionId })
      expect(await agentConversations().countDocuments({ sessionId: first.sessionId })).toBe(1)
    })

    test('the same id comes from the same pair, and a different one from a different pair', () => {
      expect(oincognitoSessionId(teamId, owner)).toBe(oincognitoSessionId(teamId, owner))
      expect(oincognitoSessionId(teamId, owner)).not.toBe(oincognitoSessionId(teamId, id()))
      expect(oincognitoSessionId(teamId, owner)).toMatch(/^[0-9a-f-]{36}$/)
    })

    test('five at once make one Bot', async () => {
      const other = id()
      const who = { teamId, userId: other }
      const results = await Promise.all(
        Array.from({ length: 5 }, () => provisionOIncognito(who, makeFor(other))),
      )

      expect(new Set(results.map((r) => r.sessionId)).size).toBe(1)
      expect(results.filter((r) => r.created).length).toBeGreaterThanOrEqual(1)
      expect(await agentConversations().countDocuments({ sessionId: results[0]!.sessionId })).toBe(
        1,
      )
    })

    test('nothing is created by importing or reading it', async () => {
      const before = await agentConversations().countDocuments({ teamId, title: OINCOGNITO_NAME })

      await provisionOIncognito({ teamId, userId: owner }, makeFor(owner))
      expect(await agentConversations().countDocuments({ teamId, title: OINCOGNITO_NAME })).toBe(
        before,
      )
    })
  })

  describe('owner routes', () => {
    let enabled = true
    const created: string[] = []
    const routes = createReservedBotRoutes({
      enabled: () => enabled,
      makeBot: async (_c, team, sessionId, plan) => {
        created.push(sessionId)
        await agentConversations().insertOne(
          base(sessionId, {
            teamId: team,
            avatar: '05-rembrandt',
            title: plan.name,
            instructions: plan.instructions,
            reservedFromBots: true,
          }) as never,
        )
      },
    })
    const app = new Hono().route('/mexerica-reserved', routes).onError(errorHandler)
    const call = (
      path: string,
      init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
    ) =>
      app.request(`/mexerica-reserved${path}`, {
        method: init.method ?? 'GET',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          ...(init.headers ?? {}),
        },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      })
    const put = (sessionId: string, body: unknown) =>
      call(`/bots/${sessionId}?teamId=${teamId}`, { method: 'PUT', body })

    test('capabilities are announced only when the flag is on, and an old server answers 404', async () => {
      expect((await call(`/capabilities?teamId=${teamId}`)).status).toBe(200)
      expect(await (await call(`/capabilities?teamId=${teamId}`)).json()).toEqual({
        reservedBots: 1,
      })
      enabled = false
      expect((await call(`/capabilities?teamId=${teamId}`)).status).toBe(404)
      expect(
        (await call(`/oincognito?teamId=${teamId}`, { method: 'POST', body: {} })).status,
      ).toBe(404)
      enabled = true
    })

    test('the owner reads whether a Bot is reserved, and only of their own Bot', async () => {
      const read = async (sessionId: string) => call(`/bots/${sessionId}?teamId=${teamId}`)

      expect(await (await read(secret)).json()).toEqual({ reserved: true })
      expect(await (await read(plain)).json()).toEqual({ reserved: false })
      expect((await read(secretChild)).status).toBe(404)
      expect((await read(uuid())).status).toBe(404)
    })

    test('turning it on for a Bot that already exists is refused, and changes and deletes nothing', async () => {
      const bot = uuid()
      const withChat = uuid()
      const path = join(scratch, 'shared-folder')

      await agentConversations().insertMany([
        base(bot, { avatar: '05-rembrandt', instructions: 'keep me', workspace: { path } }),
        base(withChat, { avatar: '05-rembrandt' }),
        base(uuid(), { kind: 'channel', agentSessionIds: [withChat, plain] }),
      ] as never)
      await agentMessages().insertOne({
        sessionId: bot,
        userId: owner,
        role: 'user',
        messageId: 'm-existing',
        index: 0,
        parts: [{ type: 'text', text: 'already here' }],
        createdAt: date,
        updatedAt: date,
      } as never)

      for (const target of [bot, withChat]) {
        const response = await put(target, { reserved: true })

        expect(response.status).toBe(409)
        expect(await response.json()).toMatchObject({
          error: { code: 'reserved_bot_creation_only' },
        })
        expect(await reservedRootOf(target)).toBeNull()
      }
      const kept = await agentConversations().findOne({ sessionId: bot })

      expect(kept).toMatchObject({ instructions: 'keep me', userId: owner, teamId })
      expect(kept?.reservedFromBots).toBeUndefined()
      expect(await agentMessages().countDocuments({ sessionId: bot })).toBe(1)
      expect(await agentConversations().countDocuments({ sessionId: withChat })).toBe(1)
    })

    test('asking again for a Bot that is already reserved changes nothing', async () => {
      const response = await put(secret, { reserved: true })

      expect(response.status).toBe(200)
      expect(await reservedRootOf(secret)).toBe(secret)
    })

    test('releasing takes the explicit confirmation, and deletes nothing', async () => {
      expect((await put(secret, { reserved: false })).status).toBe(400)
      expect(await reservedRootOf(secret)).toBe(secret)
      const bot = uuid()

      await agentConversations().insertOne(
        base(bot, { avatar: '05-rembrandt', reservedFromBots: true, title: 'Keep me' }) as never,
      )
      await agentMessages().insertOne({
        sessionId: bot,
        userId: owner,
        role: 'user',
        messageId: 'k',
        index: 0,
        parts: [{ type: 'text', text: 'kept' }],
        createdAt: date,
        updatedAt: date,
      } as never)
      expect((await put(bot, { reserved: false, confirmRelease: true })).status).toBe(200)
      expect(await reservedRootOf(bot)).toBeNull()
      expect(await agentConversations().findOne({ sessionId: bot })).toMatchObject({
        title: 'Keep me',
      })
      expect(await agentMessages().countDocuments({ sessionId: bot })).toBe(1)
    })

    test("only the owner's own Bots, never a sub-agent, a chat, or another person's", async () => {
      expect((await put(secretChild, { reserved: true })).status).toBe(404)
      expect((await put(secretChat, { reserved: true })).status).toBe(404)
      expect((await put(uuid(), { reserved: true })).status).toBe(404)
      const foreign = uuid()

      await agentConversations().insertOne(
        base(foreign, { userId: id(), avatar: '05-rembrandt' }) as never,
      )
      expect((await put(foreign, { reserved: true })).status).toBe(404)
    })

    test('an agent token never reaches these routes', async () => {
      const agentApp = new Hono()
        .use('*', async (c, next) => {
          c.set('agentRun' as never, true as never)
          await next()
        })
        .route('/mexerica-reserved', routes)
        .onError(errorHandler)
      const response = await agentApp.request(`/mexerica-reserved/bots/${plain}?teamId=${teamId}`, {
        method: 'PUT',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ reserved: true }),
      })

      expect(response.status).toBe(404)
      expect(await reservedRootOf(plain)).toBeNull()
    })

    test('archiving keeps the protection, and the archived list shows only reserved ones', async () => {
      const bot = uuid()

      await agentConversations().insertOne(
        base(bot, { avatar: '05-rembrandt', reservedFromBots: true, archivedAt: date }) as never,
      )
      expect(await reservedRootOf(bot)).toBe(bot)
      const listed = (await (await call(`/archived?teamId=${teamId}`)).json()) as {
        bots: { sessionId: string }[]
      }

      expect(listed.bots.map((b) => b.sessionId)).toContain(bot)
      expect(listed.bots.map((b) => b.sessionId)).not.toContain(plain)
    })

    test('the model is previewed before it is created, and created once, reserved', async () => {
      await agentConversations().deleteOne({ sessionId: oincognitoSessionId(teamId, owner) })
      const preview = (await (
        await call(`/oincognito/preview?teamId=${teamId}`, {
          method: 'POST',
          body: { locale: 'pt-BR' },
        })
      ).json()) as {
        plan: { name: string; reserved: boolean; permissions: string }
        exists: boolean
      }

      expect(preview.plan).toMatchObject({
        name: 'OIncognito',
        reserved: true,
        permissions: 'auto-mode',
      })
      expect(preview.exists).toBe(false)
      const first = await call(`/oincognito?teamId=${teamId}`, { method: 'POST', body: {} })
      const second = await call(`/oincognito?teamId=${teamId}`, { method: 'POST', body: {} })

      expect(first.status).toBe(201)
      expect(second.status).toBe(200)
      const a = (await first.json()) as { sessionId: string }
      const b = (await second.json()) as { sessionId: string }

      expect(a.sessionId).toBe(b.sessionId)
      expect(created.filter((s) => s === a.sessionId)).toHaveLength(1)
      expect(await reservedRootOf(a.sessionId)).toBe(a.sessionId)
      const again = (await (
        await call(`/oincognito/preview?teamId=${teamId}`, { method: 'POST', body: {} })
      ).json()) as { exists: boolean }

      expect(again.exists).toBe(true)
    })

    test('a request with extra fields is refused', async () => {
      expect(
        (await call(`/oincognito?teamId=${teamId}`, { method: 'POST', body: { name: 'Other' } }))
          .status,
      ).toBe(400)
    })
  })
})
