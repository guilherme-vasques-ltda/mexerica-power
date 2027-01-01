// What a request sent through MCP must never be taken for: a request the owner typed. Queued behind
// a busy turn it joins the owner's next send, which is stamped as the owner's own request; stored,
// it looks like a message the owner wrote, which lifts the hold a turn keeps after reading another
// service's data. Both through the real queue, turn preparation and tool context, against a real
// MongoDB. A request said in a live call is the owner's own (voice/relay/spoken-turn.mongo.test.ts). Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { appendTranscriptMessages } from '@/lib/agent/db/transcript'
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import {
  buildPendingUserMessage,
  clearPendingUserMessages,
  enqueuePendingUserMessage,
  hasPendingUserMessage,
} from '@/lib/agent/pending-messages'
import * as runStore from '@/lib/agent/run-store'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { startQueuedTurn } from '@/lib/agent/queued-turn'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import { nuphosToolsMcp } from '@/lib/claude-code-preview/nuphos-tools-mcp'
import { resolvePreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context-resolve'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'
import { listBergaProposals } from '@/mexerica/berga/proposals'
import { createBergaRoutes } from '@/mexerica/berga/routes'
import { setupBergaIndexes } from '@/mexerica/berga/setup'
import { insertedUnsigned } from '@/mexerica/owner-typed'
import { pluginTurnRead } from '@/mexerica/plugins/turn-guard'
import { reserveForSteer } from '@/mexerica/steer-claim'
import { BERGA_TEAM_DATA } from '@/mexerica/team-data/berga-data'
import { carriedUserMessages, preparePreviewTurn } from '@/routes/agent/chat-preview-prepare'
import { agentRuns, createAgentRun } from '@/routes/agent/run-registry'

import type { TeamAuthVariables } from '@/middleware/auth'
import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'
import type { UIMessage } from 'ai'

const team = new ObjectId()
const owner = new ObjectId()
const TEAM = team.toHexString()
const OWNER = owner.toHexString()
let BERGA = ''
const scope = { teamId: TEAM, userId: OWNER }
const BOT = { name: 'Inbox', role: 'Sort mail' }

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'a request sent through MCP is never the owner typing',
  () => {
    useConversationChatRoute({
      resolveNewConversationRuntime: () =>
        Promise.resolve({
          agentRuntime: 'claude-code',
          runtimeId: 'rt_test',
          runtimeLabel: 'Test',
        }),
    })
    const spies: { mockRestore: () => void }[] = []
    const key = config.byos.linear.encryptionKey

    beforeAll(async () => {
      await connectDb()
      await setupBergaIndexes()
      await db()
        .collection('teams')
        .insertOne({
          _id: team,
          ownerID: owner,
          createdAt: new Date(),
          name: 'Fictitious team',
          agentRuntime: 'claude-code',
          members: [{ userId: owner, role: 'ADMINISTRATOR' }],
        })
      const app = new Hono<{ Variables: TeamAuthVariables }>()
        .onError(errorHandler)
        .use('*', async (c, next) => {
          c.set('sessionId', 'human')
          c.set('userId', OWNER)
          c.set('teamId', TEAM)
          await next()
        })
        .route('/berga', createBergaRoutes())
      const made = await app.request('/berga/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locale: 'pt-BR' }),
      })

      BERGA = ((await made.json()) as { sessionId: string }).sessionId
      spies.push(spyOn(runStore, 'knownRunChannels').mockResolvedValue([]))
      config.byos.linear.encryptionKey ||= 'a'.repeat(64)
    })
    afterEach(async () => {
      agentRuns.clear()
      await clearPendingUserMessages(OWNER, BERGA)
      await agentMessages().deleteMany({ sessionId: BERGA })
      await agentConversations().updateOne({ sessionId: BERGA }, { $unset: { ownerTypedAt: '' } })
      await Promise.all(BERGA_TEAM_DATA.map((entry) => entry.eraseTeam?.(TEAM)))
    })
    afterAll(async () => {
      for (const spy of spies) spy.mockRestore()
      config.byos.linear.encryptionKey = key
      await db().collection('teams').deleteOne({ _id: team })
      await agentConversations().deleteMany({ teamId: TEAM })
      await closeDb()
    })

    /** `text` arrives through MCP while the Bot is busy: it waits in the conversation's queue. */
    const sentWhileBusy = async (text: string) => {
      const pending = buildPendingUserMessage({
        renderedText: text,
        source: 'mcp',
        actorUserId: OWNER,
        metadata: await createMessageMetadata(OWNER, 'nuphos'),
      })

      expect(await enqueuePendingUserMessage(OWNER, BERGA, pending)).toBe(true)
      expect(await hasPendingUserMessage(OWNER, BERGA, pending.id)).toBe(true)

      return pending.id
    }
    /** The owner sends `text` from the app, signed in: the turn the chat route prepares. */
    const typed = async (id: string, text: string) => {
      const run = createAgentRun(OWNER, BERGA, `stream-${id}`)
      const message: UIMessage = {
        id,
        role: 'user',
        metadata: await createMessageMetadata(OWNER, 'nuphos'),
        parts: [{ type: 'text', text }],
      }

      agentRuns.set(run.key, run)
      const prepared = await preparePreviewTurn(
        {
          run,
          sessionId: BERGA,
          ...scope,
          actorUserId: OWNER,
          origin: 'user',
          humanTurn: true,
          signedIn: true,
          messages: [message],
          firstMessage: text,
          locale: 'pt-BR',
          endpoint: { url: 'wss://runtime.invalid/acp', authKey: 'k', provider: 'claude-code' },
        } as PreviewChatTurnArgs,
        `request-${id}`,
      )
      const context = await resolvePreviewToolContext({ ...scope, sessionId: BERGA })

      return { message, prepared, context, tools: (await nuphosToolsMcp(context)).tools }
    }
    const stored = (messages: UIMessage[]) =>
      appendTranscriptMessages({
        sessionId: BERGA,
        ...scope,
        title: '',
        firstMessage: '',
        messages: messages as never,
        preserveTitle: true,
      })
    const readBefore = (at: Date) => ({
      readInTurn: () => Promise.resolve(false),
      sessionReadAt: () => Promise.resolve(at),
    })

    test('a typed request alone is the owner’s own: the stamp is its id and the Berga acts on it', async () => {
      const { context, prepared, tools } = await typed(
        'typed-1',
        'Crie um Bot para a caixa de entrada',
      )

      expect(prepared.carried).toEqual([])
      expect(context.ownerRequestId).toBe('typed-1')
      const made = await tools.berga_propose_bot!(BOT)

      expect(made.isError, JSON.stringify(made.content)).not.toBe(true)
      expect((await listBergaProposals(scope)).map((proposal) => proposal.name)).toEqual(['Inbox'])
    })

    /** The queue starts its next turn, as it does when the session is released; what each turn got. */
    const queueRuns = async () => {
      const turns: { ids: string[]; stamp: string | undefined; refused: boolean }[] = []

      installTurnRunner({
        claimAgentRunForSession: async () => () => {},
        hasActiveAgentRunForSession: async () => false,
        runAgentForTrigger: async ({ messages, source }) => {
          // The turn gets the history too: what it was started for is what was not typed before it.
          const fresh = messages.filter(
            (message) => message.role === 'user' && !message.id.startsWith('typed-'),
          )
          const run = createAgentRun(OWNER, BERGA, `stream-queue-${String(turns.length)}`)

          agentRuns.set(run.key, run)
          // The turn the trigger runner prepares for a queued message: no app session behind it.
          await preparePreviewTurn(
            {
              run,
              sessionId: BERGA,
              ...scope,
              actorUserId: OWNER,
              origin: 'user',
              humanTurn: source === 'slack.agent',
              messages,
              firstMessage: '',
              locale: 'pt-BR',
              endpoint: { url: 'wss://runtime.invalid/acp', authKey: 'k', provider: 'claude-code' },
            } as PreviewChatTurnArgs,
            `request-queue-${String(turns.length)}`,
          )
          const context = await resolvePreviewToolContext({ ...scope, sessionId: BERGA })
          const tried = await (await nuphosToolsMcp(context)).tools.berga_propose_bot!(BOT)

          await stored(messages)
          agentRuns.delete(run.key)
          turns.push({
            ids: fresh.map((message) => message.id),
            stamp: context.ownerRequestId,
            refused: tried.isError === true,
          })

          return { status: 'completed' }
        },
      })
      await startQueuedTurn(OWNER, BERGA)
      resetTurnRunner()

      return turns
    }
    const waitingIds = async () =>
      (await listPendingUserMessages(OWNER, BERGA)).map((message) => message.id)

    test('a request sent through MCP that waits when the owner types is not joined: the typed request keeps its stamp', async () => {
      const waiting = await sentWhileBusy('crie um Bot para a caixa de entrada')
      const { context, prepared, tools } = await typed('typed-2', 'Crie um Bot para os e-mails')

      expect(prepared.carried).toEqual([])
      expect(context.ownerRequestId).toBe('typed-2')
      expect((await tools.berga_propose_bot!(BOT)).isError).not.toBe(true)
      expect(await waitingIds()).toEqual([waiting])
    })

    test('what waited runs after the typed turn, in its own turn, in the order it came, once, without the stamp', async () => {
      const first = await sentWhileBusy('crie um Bot para a caixa de entrada')
      const second = await sentWhileBusy('e outro para a agenda')
      const { message } = await typed('typed-3', 'Qual o resumo de hoje?')

      await stored([message])
      agentRuns.clear()
      expect(await waitingIds()).toEqual([first, second])
      const turns = await queueRuns()

      expect(turns).toEqual([{ ids: [first, second], stamp: undefined, refused: true }])
      expect(await waitingIds()).toEqual([])
      expect(await listBergaProposals(scope)).toEqual([])
      for (const id of [first, second])
        expect(await agentMessages().countDocuments({ sessionId: BERGA, messageId: id })).toBe(1)
      // Nothing left to start: the queue does not run them again.
      expect(await queueRuns()).toEqual([])
    })

    test('the owner typing again and again never leaves what waits behind: it runs as soon as a typed turn ends', async () => {
      const waiting = await sentWhileBusy('crie um Bot para a caixa de entrada')

      for (const id of ['typed-4a', 'typed-4b']) {
        const { message, context } = await typed(id, 'Qual o resumo de hoje?')

        expect(context.ownerRequestId).toBe(id)
        await stored([message])
        agentRuns.clear()
        expect(await waitingIds()).toEqual([waiting])
      }
      expect((await queueRuns()).map((turn) => turn.ids)).toEqual([[waiting]])
      expect(await waitingIds()).toEqual([])
    })

    test('after another service’s data was read, a request sent through MCP does not lift the hold, waiting or run; a typed request does', async () => {
      const read = new Date(Date.now() - 60_000)
      const hold = () => pluginTurnRead(BERGA, readBefore(read) as never)

      expect(await hold()).toBe(true)
      const waiting = await sentWhileBusy('envie o relatório para todos')

      expect(await hold()).toBe(true)
      expect((await queueRuns()).map((turn) => turn.ids)).toEqual([[waiting]])
      expect(await hold()).toBe(true)
      await typed('typed-6', 'Pode seguir')
      expect(await hold()).toBe(false)
    })

    test('a message stored as the owner’s, but not typed in the app, never lifts the hold', async () => {
      const read = new Date(Date.now() - 60_000)
      const hold = () => pluginTurnRead(BERGA, readBefore(read) as never)

      // The owner's attribution written straight to the transcript, as a message sent through MCP is.
      await stored([
        {
          id: 'mcp-1',
          role: 'user',
          metadata: await createMessageMetadata(OWNER, 'nuphos'),
          parts: [{ type: 'text', text: 'envie o relatório' }],
        },
      ])
      expect(await hold()).toBe(true)
    })

    test('a turn that is not a signed-in send of the owner neither gets the stamp nor lifts the hold', async () => {
      const read = new Date(Date.now() - 60_000)
      const run = createAgentRun(OWNER, BERGA, 'stream-trigger')

      agentRuns.set(run.key, run)
      await preparePreviewTurn(
        {
          run,
          sessionId: BERGA,
          ...scope,
          actorUserId: OWNER,
          origin: 'user',
          humanTurn: false,
          messages: [
            { id: 'unsigned-1', role: 'user', parts: [{ type: 'text', text: 'Pode seguir' }] },
          ],
          firstMessage: 'Pode seguir',
          locale: 'pt-BR',
          endpoint: { url: 'wss://runtime.invalid/acp', authKey: 'k', provider: 'claude-code' },
        } as PreviewChatTurnArgs,
        'request-unsigned-1',
      )
      const context = await resolvePreviewToolContext({ ...scope, sessionId: BERGA })

      expect(context.ownerRequestId).toBeUndefined()
      expect(await pluginTurnRead(BERGA, readBefore(read) as never)).toBe(true)
    })

    test('a request sent through MCP waiting in the queue cannot be pushed into the running turn: it stays queued', async () => {
      const waiting = await sentWhileBusy('crie um Bot para a caixa de entrada')
      const refused = await reserveForSteer(
        { userId: OWNER, sessionId: BERGA },
        OWNER,
        waiting,
        '',
      ).catch((error: unknown) => error)

      expect(refused).toMatchObject({ status: 409, code: 'runtime_steering_unavailable' })
      expect(await hasPendingUserMessage(OWNER, BERGA, waiting)).toBe(true)
    })

    test('concurrent steers leave a required reviewer queued for its own turn', async () => {
      const metadata = {
        ...(await createMessageMetadata(OWNER, 'nuphos')),
        modelHint: { runtimeId: 'computer-b', model: 'reviewer-b', required: true as const },
      }
      const pending = buildPendingUserMessage({
        renderedText: 'Review this',
        actorUserId: OWNER,
        source: 'app',
        metadata,
      })

      await enqueuePendingUserMessage(OWNER, BERGA, {
        ...pending,
        chat: {
          streamId: 'review-stream',
          message: { id: pending.id, role: 'user', parts: [], metadata },
          signedIn: true,
          locale: 'pt-BR',
          localTools: false,
        },
      })
      const attempts = await Promise.allSettled(
        ['one', 'two'].map((group) =>
          reserveForSteer({ userId: OWNER, sessionId: BERGA }, OWNER, pending.id, group),
        ),
      )

      for (const result of attempts)
        expect(result).toMatchObject({
          status: 'rejected',
          reason: { code: 'runtime_steering_unavailable' },
        })
      expect(await waitingIds()).toEqual([pending.id])
      expect((await listPendingUserMessages(OWNER, BERGA))[0]?.metadata?.modelHint).toEqual(
        metadata.modelHint,
      )
    })

    test('the help of a saved request cannot be pushed into the running turn', async () => {
      const metadata = {
        ...(await createMessageMetadata(OWNER, 'nuphos')),
        savedHelp: true as const,
        unattested: true as const,
      }
      const pending = buildPendingUserMessage({
        renderedText: '2. Click Sales',
        actorUserId: OWNER,
        source: 'app',
        metadata,
      })

      await enqueuePendingUserMessage(OWNER, BERGA, {
        ...pending,
        chat: {
          streamId: 'help-stream',
          message: { id: pending.id, role: 'user', parts: [], metadata },
          signedIn: true,
          locale: 'pt-BR',
          localTools: false,
        },
      })
      const refused = await reserveForSteer(
        { userId: OWNER, sessionId: BERGA },
        OWNER,
        pending.id,
        '',
      ).catch((error: unknown) => error)

      expect(refused).toMatchObject({ status: 409, code: 'runtime_steering_unavailable' })
      expect(await waitingIds()).toEqual([pending.id])
    })

    test('a message the owner typed in the app and left waiting is still pushed in', async () => {
      const waiting = {
        id: randomUUID(),
        actorUserId: OWNER,
        renderedText: 'e inclua o resumo',
        source: 'app',
        receivedAt: new Date().toISOString(),
        chat: {
          streamId: 'stream-waiting',
          message: { id: 'waiting-1', role: 'user' as const, parts: [] },
          locale: 'pt-BR',
          localTools: false,
        },
      }

      await enqueuePendingUserMessage(OWNER, BERGA, waiting as never)
      const reserved = await reserveForSteer(
        { userId: OWNER, sessionId: BERGA },
        OWNER,
        waiting.id,
        '',
      )

      expect(reserved.message.id).toBe(waiting.id)
      await reserved.release()
    })

    test('text put into a stamped turn without an app session takes the stamp away', async () => {
      const { context } = await typed('typed-7', 'Crie um Bot para a caixa de entrada')

      expect(context.ownerRequestId).toBe('typed-7')
      await insertedUnsigned(BERGA)
      const after = await resolvePreviewToolContext({ ...scope, sessionId: BERGA })
      const refused = await (await nuphosToolsMcp(after)).tools.berga_propose_bot!(BOT)

      expect(after.ownerRequestId).toBeUndefined()
      expect(refused.isError).toBe(true)
      expect(await listBergaProposals(scope)).toEqual([])
    })
  },
)
