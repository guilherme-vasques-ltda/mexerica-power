import { mkdir, mkdtemp, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { addChannelAgent, removeChannelAgent } from '@/lib/agent/db/bot-membership'
import { agentConversations } from '@/lib/agent/db/shared'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { prepareThread } from '@/lib/agent/thread-delegation'
import { renameConversationTool } from '@/lib/agent/tools-rename'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { signNuphosToken } from '@/lib/identity/auth'
import { cliTokens, mintCliToken } from '@/lib/identity/cli-tokens'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { attachOpenAbSession } from '@/lib/claude-code-preview/openab-session-attach'
import { readRuntimeFile } from '@/lib/claude-code-preview/runtime-file'
import { withRenameUndo } from '@/mexerica/act-alone/rename'
import { aloneActions } from '@/mexerica/act-alone/store'
import { agent } from '@/routes/agent/router'
import '@/routes/agent/routes-memories'
import '@/routes/agent/routes-memories-insights'
import { channelRoutes } from '@/routes/agent/routes-channels'
import { readAsBot } from '@/routes/agent/routes-channels-bot'
import { nuphosAsk } from '@/routes/mcp/ask'
import { nuphosCheck } from '@/routes/mcp/check'
import {
  nuphosArchiveSession,
  nuphosEvents,
  nuphosListQueue,
  nuphosRemoveQueued,
  nuphosStop,
} from '@/routes/mcp/control'
import { nuphosFiles } from '@/routes/mcp/files'
import { nuphosFindPrSessions } from '@/routes/mcp/resources'
import { nuphosUpdateSession } from '@/routes/mcp/sessions'
import { registerRuntimeFileRoutes } from '@/routes/teams/runtime-files'

import { assertRoomBelow, observerMayReach, reservedRootOf } from './boundary'
import { assertFolderSeparate } from './folders'
import { clearReservedMarks, reservedJoinTerms } from './groups'
import { reservedMemoryGate } from './memory'
import { SHARE_NOT_OWNER } from './share'
import { threadShareGate } from './threads'

import type { ShareDeps } from './share'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { McpCallContext } from '@/routes/mcp/types'

const id = () => new ObjectId().toHexString()
const uuid = () => crypto.randomUUID()
const owner = id()
const teammate = id()
const teamId = id()
const date = new Date()

const secret = uuid()
const secretChild = uuid()
const secretChat = uuid()
const plain = uuid()
const plainChild = uuid()
const legacyChat = uuid()
const deep = Array.from({ length: 26 }, () => uuid())
let scratch = ''
let ownerToken = ''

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

const person = { userId: owner, teamId } as McpCallContext
const run = { userId: owner, teamId, agentRun: true } as McpCallContext
const asBot = (botSessionId: string) =>
  ({
    userId: owner,
    teamId,
    cliToken: { principal: { id: 'token', kind: 'agent', name: 'Bot', botSessionId } },
  }) as unknown as McpCallContext
const notFound = (result: unknown) => JSON.stringify(result).includes('not found')

describe('each surface checks the conversation it resolved (MEP-1574)', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    await agentConversations().createIndex({ sessionId: 1 }, { unique: true })
    scratch = await mkdtemp(join(tmpdir(), 'surfaces-'))
    for (const userId of [owner, teammate])
      await users().insertOne({
        _id: new ObjectId(userId),
        name: 'Example',
        username: userId,
        email: `${userId}@example.invalid`,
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
      members: [
        { userId: new ObjectId(owner), role: 'ADMINISTRATOR', joinedAt: date },
        { userId: new ObjectId(teammate), role: 'VIEWER', joinedAt: date },
      ],
    })
    const link = { provider: 'github', repository: 'acme/repo', number: 7, kind: 'pull_request' }

    await agentConversations().insertMany([
      base(secret, { avatar: '05-rembrandt', reservedFromBots: true, title: 'Diary' }),
      base(secretChild, { parentSessionId: secret, linkedResources: [link] }),
      base(secretChat, { kind: 'channel', agentSessionIds: [secret] }),
      base(plain, { avatar: '05-rembrandt', title: 'Plain' }),
      base(plainChild, { parentSessionId: plain, linkedResources: [link] }),
      base(legacyChat, { kind: 'channel', agentSessionIds: [plain, secret] }),
      ...deep.map((sessionId, index) =>
        base(sessionId, { parentSessionId: index === 0 ? secret : deep[index - 1] }),
      ),
    ] as never)
    ownerToken = await createUserSession(owner)
  })

  afterAll(async () => {
    await agentConversations().deleteMany({ teamId })
    await cliTokens().deleteMany({ userId: owner })
    await userSessions().deleteMany({ userId: owner })
    await users().deleteMany({ _id: { $in: [new ObjectId(owner), new ObjectId(teammate)] } })
    await teams().deleteMany({ _id: new ObjectId(teamId) })
    await rm(scratch, { recursive: true, force: true })
    await closeDb()
  })

  describe('1. a conversation’s files', () => {
    test('over MCP, a run, an unbound token and another Bot read none of what is inside; the Bot itself and a person do', async () => {
      for (const ctx of [run, asBot(plain)])
        expect(notFound(await nuphosFiles({ session_id: secretChild }, ctx))).toBe(true)
      expect(notFound(await nuphosFiles({ session_id: plainChild }, run))).toBe(false)
      expect(notFound(await nuphosFiles({ session_id: secretChild }, person))).toBe(false)
      expect(notFound(await nuphosFiles({ session_id: secretChild }, asBot(secret)))).toBe(false)
    })

    test('over REST, the three runtime file routes answer not found to an agent, before any runtime is asked', async () => {
      const as = (vars: Record<string, unknown>) => {
        const teamScoped = new Hono()

        teamScoped.use('*', async (c, next) => {
          for (const [key, value] of Object.entries(vars)) c.set(key as never, value as never)
          c.set('teamId' as never, teamId as never)
          await next()
        })
        registerRuntimeFileRoutes(teamScoped as never)
        teamScoped.onError(errorHandler)

        return teamScoped
      }
      const target = (sessionId: string) =>
        `/agent-runtimes/rt/files/content?sessionId=${sessionId}&path=a.txt`
      const message = async (response: Response) =>
        ((await response.json()) as { error?: { message?: string } }).error?.message

      for (const vars of [
        { userId: owner, agentRun: true },
        { userId: owner, cliToken: { kind: 'agent', botSessionId: plain } },
      ]) {
        const app = as(vars)

        expect(await message(await app.request(target(secretChild)))).toBe('Conversation not found')
        expect(await message(await app.request(target(secretChild).replace('/content', '')))).toBe(
          'Conversation not found',
        )
        expect(
          (
            await app.request('/agent-runtimes/rt/files/transfer', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ sessionId: secretChild, path: 'a.txt' }),
            })
          ).status,
        ).toBe(404)
        expect(await message(await app.request(target(plainChild)))).not.toBe(
          'Conversation not found',
        )
      }
      expect(await message(await as({ userId: owner }).request(target(secretChild)))).not.toBe(
        'Conversation not found',
      )
    })

    test('the runtime read itself still answers for a person, on the same conversation', async () => {
      await expect(
        readRuntimeFile(teamId, owner, 'rt', secretChild, 'a.txt'),
      ).rejects.not.toMatchObject({ message: 'Conversation not found' })
    })
  })

  describe('2. what the memory ribbon read', () => {
    const call = async (bearer: string, path: string) =>
      (
        await new Hono()
          .route('/agent', agent)
          .onError(errorHandler)
          .request(`${path}${path.includes('?') ? '&' : '?'}teamId=${teamId}`, {
            headers: { authorization: `Bearer ${bearer}` },
          })
      ).status

    test('ingest and attribution of a session inside a reserved boundary are not found for a run, an unbound token and another Bot', async () => {
      const tokens = [
        signNuphosToken(owner, 60),
        (await mintCliToken({ kind: 'agent', userId: owner, teamId, name: 'Bot' })).token,
        (
          await mintCliToken({
            kind: 'agent',
            userId: owner,
            teamId,
            botSessionId: plain,
            name: 'P',
          })
        ).token,
      ]

      for (const bearer of tokens)
        for (const route of ['ingest', 'attribution'])
          expect(await call(bearer, `/agent/memories/${route}/${secretChild}`)).not.toBe(200)
      for (const bearer of tokens.slice(0, 2))
        for (const route of ['ingest', 'attribution']) {
          expect(await call(bearer, `/agent/memories/${route}/${secretChild}`)).toBe(404)
          expect(await call(bearer, `/agent/memories/${route}/${plainChild}`)).toBe(200)
        }
    })

    test('the person reads them, and a Bot token is kept to its channels by its own rules', async () => {
      const own = (
        await mintCliToken({
          kind: 'agent',
          userId: owner,
          teamId,
          botSessionId: secret,
          name: 'S',
        })
      ).token

      for (const route of ['ingest', 'attribution']) {
        expect(await call(ownerToken, `/agent/memories/${route}/${secretChild}`)).toBe(200)
        // A Bot token is limited to its channels by the token's own rules, before this check.
        expect(await call(own, `/agent/memories/${route}/${secretChild}`)).toBe(403)
      }
    })
  })

  describe('3. nuphos_check', () => {
    test('answers not found for a run and another Bot inside a boundary, and reads it for the Bot itself and a person', async () => {
      for (const ctx of [run, asBot(plain)])
        expect(notFound(await nuphosCheck({ session_id: secretChild }, ctx))).toBe(true)
      for (const ctx of [person, asBot(secret)])
        expect(notFound(await nuphosCheck({ session_id: secretChild }, ctx))).toBe(false)
      expect(notFound(await nuphosCheck({ session_id: plainChild }, run))).toBe(false)
    })
  })

  describe('4. nuphos_update_session', () => {
    test('changes nothing inside a boundary for a run or another Bot', async () => {
      for (const ctx of [run, asBot(plain)])
        expect(
          notFound(await nuphosUpdateSession({ session_id: secretChild, effort: 'low' }, ctx)),
        ).toBe(true)
      expect(
        notFound(await nuphosUpdateSession({ session_id: plainChild, effort: 'low' }, run)),
      ).toBe(false)
    })
  })

  describe('5. chats and groups', () => {
    const channel = async () => {
      const sessionId = uuid()

      await agentConversations().insertOne(
        base(sessionId, { kind: 'channel', agentSessionIds: [] }) as never,
      )

      return sessionId
    }
    const bot = async (reserved: boolean) => {
      const sessionId = uuid()

      await agentConversations().insertOne(
        base(sessionId, {
          avatar: '05-rembrandt',
          ...(reserved ? { reservedFromBots: true } : {}),
        }) as never,
      )

      return sessionId
    }
    const members = async (chat: string) =>
      (await agentConversations().findOne({ sessionId: chat }))?.agentSessionIds ?? []

    test('a reserved Bot and another Bot joining the same chat at once: one lands, never both', async () => {
      for (let round = 0; round < 15; round++) {
        const [chat, reserved, other] = [await channel(), await bot(true), await bot(false)]
        const outcome = await Promise.allSettled([
          addChannelAgent(chat, reserved, owner),
          addChannelAgent(chat, other, owner),
        ])
        const landed = await members(chat)

        expect(landed).toHaveLength(1)
        expect(outcome.filter((one) => one.status === 'fulfilled' && one.value)).toHaveLength(1)
        expect(outcome.filter((one) => one.status === 'rejected')).toHaveLength(1)
      }
    })

    test('the write itself refuses what the earlier read could not see', async () => {
      const [chat, reserved, other] = [await channel(), await bot(true), await bot(false)]
      const entering = await reservedJoinTerms(reserved)
      const others = await reservedJoinTerms(other)

      await agentConversations().updateOne(
        { sessionId: chat },
        { $set: { agentSessionIds: [other] } },
      )
      expect(
        await agentConversations().findOneAndUpdate(
          { sessionId: chat, ...entering.where },
          { $addToSet: { agentSessionIds: reserved }, ...entering.mark },
        ),
      ).toBeNull()
      await agentConversations().updateOne(
        { sessionId: chat },
        { $set: { agentSessionIds: [reserved], reservedMemberId: reserved } },
      )
      expect(
        await agentConversations().findOneAndUpdate(
          { sessionId: chat, ...others.where },
          { $addToSet: { agentSessionIds: other } },
        ),
      ).toBeNull()
      expect(await members(chat)).toEqual([reserved])
    })

    test('the mark outlives the reserved Bot in the chat, and ends with the mode', async () => {
      const [chat, reserved, other] = [await channel(), await bot(true), await bot(false)]

      await addChannelAgent(chat, reserved, owner)
      expect((await agentConversations().findOne({ sessionId: chat }))?.reservedMemberId).toBe(
        reserved,
      )
      await expect(addChannelAgent(chat, other, owner)).rejects.toMatchObject({
        code: 'reserved_bot_group',
      })
      await removeChannelAgent(chat, reserved)
      expect((await agentConversations().findOne({ sessionId: chat }))?.reservedMemberId).toBe(
        reserved,
      )
      await expect(addChannelAgent(chat, other, owner)).rejects.toMatchObject({
        code: 'reserved_bot_group',
      })
      await agentConversations().updateOne(
        { sessionId: reserved },
        { $unset: { reservedFromBots: '' } },
      )
      await clearReservedMarks(reserved)
      expect(
        (await agentConversations().findOne({ sessionId: chat }))?.reservedMemberId,
      ).toBeUndefined()
      await addChannelAgent(chat, other, owner)
      expect(await members(chat)).toEqual([other])
    })

    test('a Bot a teammate brings in as a guest goes through the same terms', async () => {
      const [chat, reserved, other] = [await channel(), await bot(true), await bot(false)]

      await agentConversations().updateOne({ sessionId: other }, { $set: { public: true } })
      await agentConversations().updateOne({ sessionId: reserved }, { $set: { public: true } })
      await addChannelAgent(chat, reserved, teammate)
      expect(await members(chat)).toEqual([reserved])
      await expect(addChannelAgent(chat, other, teammate)).rejects.toMatchObject({
        code: 'reserved_bot_group',
      })
      expect(await members(chat)).toEqual([reserved])
    })

    test('a Bot token reads only a channel in its own boundary, even when old data put it beside a reserved Bot', async () => {
      const through = (botSessionId: string, chat: string) =>
        new Hono()
          .use('*', async (c, next) => {
            c.set('userId' as never, owner as never)
            c.set('cliToken' as never, { kind: 'agent', teamId, botSessionId } as never)
            await next()
          })
          .get('/c/:sessionId', async (c) => c.json(await readAsBot(c as never, botSessionId)))
          .onError(errorHandler)
          .request(`/c/${chat}`)

      expect((await through(plain, legacyChat)).status).toBe(404)
      expect((await through(secret, legacyChat)).status).toBe(200)
    })

    test('bringing a reserved Bot into a chat by an agent is refused on the Bot the route resolved', async () => {
      const chat = await channel()
      const post = (vars: Record<string, unknown>, sessionId: string) =>
        new Hono()
          .use('*', async (c, next) => {
            for (const [key, value] of Object.entries(vars)) c.set(key as never, value as never)
            await next()
          })
          .route('/', channelRoutes)
          .onError(errorHandler)
          .request(`/conversations/${chat}/agents?teamId=${teamId}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ sessionId }),
          })

      expect((await post({ userId: owner, agentRun: true }, secret)).status).toBe(404)
      expect(await members(chat)).toEqual([])
      expect((await post({ userId: owner, agentRun: true }, plain)).status).toBe(200)
      expect((await post({ userId: owner }, secret)).status).toBe(403)
    })
  })

  describe('6. pull request lookup, depth and delegation', () => {
    test('a lookup by pull request lists what is bound inside a boundary only to a person or the Bot itself', async () => {
      const args = { team_id: teamId, repository: 'acme/repo', number: 7 }
      const listed = async (ctx: McpCallContext) =>
        (
          (await nuphosFindPrSessions(args, ctx)).structuredContent as {
            sessions: { session_id: string }[]
          }
        ).sessions.map((one) => one.session_id)

      expect(await listed(run)).toEqual([plainChild])
      expect(await listed(asBot(plain))).toEqual([plainChild])
      expect(new Set(await listed(person))).toEqual(new Set([plainChild, secretChild]))
      expect(new Set(await listed(asBot(secret)))).toEqual(new Set([plainChild, secretChild]))
    })

    test('a chain too deep to walk is a boundary of its own: nobody reaches it, not even the Bot above', async () => {
      const last = deep.at(-1) as string

      expect(await reservedRootOf(deep[10] as string)).toBe(secret)
      expect(await reservedRootOf(deep[22] as string)).toBe(secret)
      expect(await reservedRootOf(last)).toBe(`unprovable:${last}`)
      expect(await observerMayReach('', last)).toBe(false)
      expect(await observerMayReach(plain, last)).toBe(false)
      expect(await observerMayReach(secret, last)).toBe(false)
      expect(await observerMayReach(null, last)).toBe(true)
    })

    test('no Task is made below the depth the boundary can be checked to', async () => {
      await expect(assertRoomBelow(deep[5] as string)).resolves.toBeUndefined()
      await expect(assertRoomBelow(deep[21] as string)).resolves.toBeUndefined()
      await expect(assertRoomBelow(deep[22] as string)).rejects.toThrow('this deep')
      await expect(assertRoomBelow(deep.at(-1) as string)).rejects.toThrow('this deep')
      await expect(
        prepareThread(
          { userId: owner, teamId, sessionId: deep[22] as string, locale: 'en' } as never,
          (await agentConversations().findOne({ sessionId: deep[22] })) as never,
          'work',
          'Task',
          {},
        ),
      ).rejects.toThrow('this deep')
    })
  })

  describe('7. stop, archive, restore, queue and events', () => {
    test('a run and another Bot do none of it inside a boundary, and the archive state is left as it was', async () => {
      for (const ctx of [run, asBot(plain)]) {
        for (const tool of [nuphosStop, nuphosListQueue, nuphosEvents])
          expect(notFound(await tool({ session_id: secretChild }, ctx))).toBe(true)
        expect(
          notFound(await nuphosRemoveQueued({ session_id: secretChild, queued_id: 'x' }, ctx)),
        ).toBe(true)
        expect(notFound(await nuphosArchiveSession({ session_id: secretChild }, ctx))).toBe(true)
        expect(
          notFound(await nuphosArchiveSession({ session_id: secretChild, archived: false }, ctx)),
        ).toBe(true)
      }
      expect(
        (await agentConversations().findOne({ sessionId: secretChild }))?.archivedAt,
      ).toBeUndefined()
    })

    test('the Bot itself and its person archive and restore what is inside', async () => {
      for (const ctx of [asBot(secret), person]) {
        const archived = await nuphosArchiveSession({ session_id: secretChild }, ctx)

        expect(archived.isError).not.toBe(true)
        expect(
          (await agentConversations().findOne({ sessionId: secretChild }))?.archivedAt,
        ).toBeDefined()
        const restored = await nuphosArchiveSession(
          { session_id: secretChild, archived: false },
          ctx,
        )

        expect(restored.isError).not.toBe(true)
        expect(
          (await agentConversations().findOne({ sessionId: secretChild }))?.archivedAt,
        ).toBeUndefined()
      }
    })
  })

  describe('8. nuphos_ask', () => {
    test('continuing, answering and starting a Task under a reserved Bot are not found for a run or another Bot', async () => {
      const before = await agentConversations().countDocuments({ teamId, parentSessionId: secret })

      for (const ctx of [run, asBot(plain)]) {
        expect(
          notFound(
            await nuphosAsk(
              { team_id: teamId, session_id: secretChild, prompt: 'hi', wait: false },
              ctx,
            ),
          ),
        ).toBe(true)
        expect(
          notFound(
            await nuphosAsk(
              {
                team_id: teamId,
                session_id: secretChild,
                prompt: 'yes',
                request_id: 'r1',
                wait: false,
              },
              ctx,
            ),
          ),
        ).toBe(true)
        expect(
          notFound(
            await nuphosAsk(
              { team_id: teamId, parent_session_id: secret, prompt: 'hi', wait: false },
              ctx,
            ),
          ),
        ).toBe(true)
      }
      expect(await agentConversations().countDocuments({ teamId, parentSessionId: secret })).toBe(
        before,
      )
    })

    test('a context object naming a session is text for the Bot, not a target', async () => {
      const refused = await nuphosAsk(
        {
          team_id: teamId,
          session_id: secretChild,
          prompt: 'hi',
          context: { session_id: plain },
          wait: false,
        },
        asBot(plain),
      )

      expect(notFound(refused)).toBe(true)
    })
  })

  describe('9. folders', () => {
    const place = async (
      sessionId: string,
      path: string,
      extra: Record<string, unknown> = {},
      runtimeId = 'rt-a',
    ) =>
      agentConversations().insertOne(
        base(sessionId, { workspace: { kind: 'folder', path, runtimeId }, ...extra }) as never,
      )

    test('a folder is separate from a reserved Bot’s only when it is not the same, above, below, a link or a ../ to it', async () => {
      const home = join(scratch, 'diary')
      const bot = uuid()
      const other = uuid()

      await mkdir(join(home, 'inner'), { recursive: true })
      await mkdir(join(scratch, 'apart'), { recursive: true })
      await symlink(join(home, 'inner'), join(scratch, 'door'))
      await place(bot, home, { avatar: '05-rembrandt', reservedFromBots: true })
      await agentConversations().insertOne(base(other, { avatar: '05-rembrandt' }) as never)

      for (const path of [
        home,
        scratch,
        join(home, 'inner', 'deeper'),
        join(scratch, 'door'),
        join(scratch, 'apart', '..', 'diary'),
      ])
        await expect(assertFolderSeparate(other, teamId, path, 'rt-a')).rejects.toMatchObject({
          code: 'reserved_bot_folder',
        })
      await expect(
        assertFolderSeparate(other, teamId, join(scratch, 'apart'), 'rt-a'),
      ).resolves.toBeUndefined()
      await expect(assertFolderSeparate(other, teamId, home, 'rt-b')).resolves.toBeUndefined()
    })

    test('two agents on one computer share its folders; another computer or person has its own', async () => {
      const home = join(scratch, 'same-computer')
      const [bot, other, neighbour] = [uuid(), uuid(), uuid()]
      const agentOn = (userId: string, deviceId: string, provider: 'claude-code' | 'codex') =>
        localRuntimeId({ userId, deviceId, provider })
      const claude = agentOn('u1', 'd1', 'claude-code')

      await mkdir(home, { recursive: true })
      await place(bot, home, { avatar: '05-rembrandt', reservedFromBots: true }, claude)
      await agentConversations().insertOne(base(other, { avatar: '05-rembrandt' }) as never)
      await expect(
        assertFolderSeparate(other, teamId, home, agentOn('u1', 'd1', 'codex')),
      ).rejects.toMatchObject({ code: 'reserved_bot_folder' })
      for (const apart of [agentOn('u1', 'd2', 'codex'), agentOn('u2', 'd1', 'codex')])
        await expect(assertFolderSeparate(other, teamId, home, apart)).resolves.toBeUndefined()

      const taken = join(scratch, 'taken')

      await mkdir(taken, { recursive: true })
      await place(neighbour, taken, {}, agentOn('u1', 'd1', 'codex'))
      await expect(assertFolderSeparate(bot, teamId, taken, claude)).rejects.toMatchObject({
        code: 'reserved_bot_folder',
      })
    })

    test('the reserved Bot is refused a folder another session already uses, and its sub-agents may share its own', async () => {
      const home = join(scratch, 'vault')
      const bot = uuid()
      const sub = uuid()
      const subSub = uuid()
      const neighbour = uuid()

      await mkdir(home, { recursive: true })
      await place(bot, join(scratch, 'vault-own'), {
        avatar: '05-rembrandt',
        reservedFromBots: true,
      })
      await place(sub, join(scratch, 'vault-own'), { parentSessionId: bot })
      await place(subSub, join(scratch, 'vault-own'), { parentSessionId: sub })
      await place(neighbour, home)
      await expect(assertFolderSeparate(bot, teamId, home, 'rt-a')).rejects.toMatchObject({
        code: 'reserved_bot_folder',
      })
      await expect(assertFolderSeparate(sub, teamId, home, 'rt-a')).rejects.toMatchObject({
        code: 'reserved_bot_folder',
      })
      await expect(
        assertFolderSeparate(subSub, teamId, join(scratch, 'vault-own'), 'rt-a'),
      ).resolves.toBeUndefined()
      await expect(
        assertFolderSeparate(bot, teamId, join(scratch, 'vault-own', 'x'), 'rt-a'),
      ).resolves.toBeUndefined()
    })

    test('a boundary that cannot be walked is not separate from anything', async () => {
      await expect(
        assertFolderSeparate(deep.at(-1) as string, teamId, join(scratch, 'nowhere'), 'rt-a'),
      ).rejects.toMatchObject({ code: 'reserved_bot_folder' })
    })

    test('a session starting in a folder it does not keep apart is refused before the runtime is asked', async () => {
      const home = join(scratch, 'running')
      const bot = uuid()
      const other = uuid()

      await mkdir(home, { recursive: true })
      await place(bot, home, { avatar: '05-rembrandt', reservedFromBots: true })
      await place(other, home, { avatar: '05-rembrandt' })
      const endpoint = { runtimeId: 'rt-a', url: 'http://runtime.invalid', provider: 'claude-code' }
      const client = new Proxy(
        {},
        {
          get: () => {
            throw new Error('the runtime was asked')
          },
        },
      )

      await expect(
        attachOpenAbSession(
          client as never,
          teamId,
          other,
          endpoint as never,
          [],
          undefined,
          undefined,
        ),
      ).rejects.toMatchObject({ code: 'reserved_bot_folder' })
    })
  })

  describe('10. what leaves a reserved Bot is the owner’s to approve', () => {
    const never: ShareDeps = {
      ask: async () => {
        throw new Error('the card was shown')
      },
      language: async () => null,
    }
    const approves: ShareDeps = { ask: async () => 'approved', language: async () => null }

    test('a message out of the Bot asks only when the person whose turn it is owns the Bot', async () => {
      const refused = await threadShareGate(
        { userId: teammate, sessionId: secret, conversationOwnerUserId: owner },
        plain,
        'hello',
        never,
      )

      expect(refused).toEqual({ refusal: SHARE_NOT_OWNER })
      expect(
        await threadShareGate(
          { userId: owner, sessionId: secret, conversationOwnerUserId: teammate },
          plain,
          'hello',
          never,
        ),
      ).toEqual({ refusal: SHARE_NOT_OWNER })
      expect(
        await threadShareGate({ userId: owner, sessionId: secret }, plain, 'hello', approves),
      ).toEqual({ approved: true })
    })

    test('a sub-agent too deep to trace to its Bot asks nobody and sends nothing', async () => {
      const result = await threadShareGate(
        { userId: owner, sessionId: deep.at(-1) as string },
        plain,
        'hello',
        never,
      )

      expect(result).toHaveProperty('refusal')
    })

    test('a shared memory is the same: a teammate’s card is not the owner’s approval', async () => {
      const input = { scope: 'team' as const, text: 'a fact' }

      expect(
        await reservedMemoryGate({ userId: teammate, conversationId: secret, input }, never),
      ).toEqual({
        refusal: SHARE_NOT_OWNER,
      })
      expect(
        await reservedMemoryGate({ userId: owner, conversationId: secret, input }, approves),
      ).toEqual({})
    })
  })

  describe('renaming a conversation', () => {
    const rename = async (from: string, session_id: string, title: string) => {
      const turn = { userId: owner, teamId, sessionId: from } as PreviewToolContext
      const { rename_conversation: tool } = withRenameUndo(
        { rename_conversation: renameConversationTool(owner, from, teamId) },
        turn,
      )

      return tool.execute!({ title, session_id } as never, {} as never)
    }
    const titleOf = async (sessionId: string) =>
      (await agentConversations().findOne({ sessionId }))?.title

    test('crosses the line in neither direction and never tells the name it had', async () => {
      for (const [from, target] of [
        [plain, secretChild],
        [secret, plainChild],
      ] as const) {
        const before = await titleOf(target)
        const result = await rename(from, target, 'Another name')

        expect(result).toEqual({ error: expect.stringContaining('not found') })
        expect(await titleOf(target)).toBe(before)
      }
    })

    test('each still renames what is on its own side', async () => {
      expect(await rename(secret, secretChild, 'Pages')).toMatchObject({ title: 'Pages' })
      expect(await rename(plain, plainChild, 'Report')).toMatchObject({ title: 'Report' })
      await aloneActions().deleteMany({ teamId })
    })
  })
})
