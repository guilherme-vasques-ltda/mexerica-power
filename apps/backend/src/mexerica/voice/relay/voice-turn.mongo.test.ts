// A request said in a live call, from the relay's send to the turn that runs it: the mark the
// server puts on the message, and what a turn with such an input may not do. The real send, queue,
// turn preparation and Full Access switch, against a real MongoDB; only the runtime is a double.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { getSessionBypass, setSessionBypass } from '@/lib/agent/auto-mode/store'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { appendTranscriptMessages } from '@/lib/agent/db/transcript'
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { clearPendingUserMessages } from '@/lib/agent/pending-messages'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { startQueuedTurn } from '@/lib/agent/queued-turn'
import * as runStore from '@/lib/agent/run-store'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import { closeDb, connectDb, db } from '@/lib/db'
import { preparePreviewTurn } from '@/routes/agent/chat-preview-prepare'
import { agentRuns, createAgentRun } from '@/routes/agent/run-registry'

import { conversationBridge } from './chat'
import { voiceOriginOf } from './origin'

import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'
import type { UIMessage } from 'ai'

const OWNER = new ObjectId().toHexString()
const TEAM = new ObjectId().toHexString()
const BOT = new ObjectId().toHexString()
const OTHER = new ObjectId().toHexString()
const scope = { teamId: TEAM, userId: OWNER }

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'a turn started by words said in a live call',
  () => {
    const spies: { mockRestore: () => void }[] = []
    /** What the Full Access switch answered while each turn ran, here and in another conversation. */
    const during: { here: boolean; other: boolean; inputs: string[] }[] = []
    let streams = 0

    beforeAll(async () => {
      await connectDb()
      for (const sessionId of [BOT, OTHER])
        await agentConversations().insertOne({
          sessionId,
          ...scope,
          title: 'Bot',
          avatar: 'bot',
          firstMessage: '',
          messageCount: 0,
          createdAt: new Date(),
          lastActiveAt: new Date(),
        } as never)
      await setSessionBypass(BOT, OWNER, true)
      await setSessionBypass(OTHER, OWNER, true)
      spies.push(spyOn(runStore, 'knownRunChannels').mockResolvedValue([]))
    })
    afterEach(async () => {
      resetTurnRunner()
      agentRuns.clear()
      during.length = 0
      await clearPendingUserMessages(OWNER, BOT)
      await agentMessages().deleteMany({ sessionId: BOT })
    })
    afterAll(async () => {
      for (const spy of spies) spy.mockRestore()
      await agentConversations().deleteMany({ teamId: TEAM })
      await db().collection('auto_mode_authorizations').deleteMany({ userId: OWNER })
      await closeDb()
    })

    const stored = (messages: UIMessage[]) =>
      appendTranscriptMessages({
        sessionId: BOT,
        ...scope,
        title: '',
        firstMessage: '',
        messages: messages as never,
        preserveTitle: true,
      })
    /** One turn as the server prepares it, with a runtime that asks mid-turn whether it may act unasked. */
    const turn = async (messages: UIMessage[], typed = false) => {
      const run = createAgentRun(OWNER, BOT, `stream-${String(++streams)}`)

      agentRuns.set(run.key, run)
      const prepared = await preparePreviewTurn(
        {
          run,
          sessionId: BOT,
          ...scope,
          actorUserId: OWNER,
          origin: 'user',
          humanTurn: typed,
          ...(typed ? { signedIn: true } : {}),
          messages,
          firstMessage: '',
          locale: 'pt-BR',
          endpoint: { url: 'wss://runtime.invalid/acp', authKey: 'k', provider: 'claude-code' },
        } as PreviewChatTurnArgs,
        `request-${String(streams)}`,
      )

      await stored(messages)
      during.push({
        here: await getSessionBypass(BOT, OWNER),
        other: await getSessionBypass(OTHER, OWNER),
        inputs: [
          ...messages.filter((message) => message.role === 'user').map((message) => message.id),
          ...prepared.carried.map((message) => message.id),
        ],
      })
      agentRuns.delete(run.key)
    }
    const runtime = () =>
      installTurnRunner({
        claimAgentRunForSession: async () => () => {},
        hasActiveAgentRunForSession: async () => false,
        runAgentForTrigger: async ({ messages }) => {
          await turn(messages)

          return { status: 'completed' }
        },
      })
    const call = (provider: string) => conversationBridge({ ...scope, sessionId: BOT, provider })
    const typedMessage = async (id: string): Promise<UIMessage> => ({
      id,
      role: 'user',
      metadata: await createMessageMetadata(OWNER, 'nuphos'),
      parts: [{ type: 'text', text: 'Qual o resumo de hoje?' }],
    })

    for (const [provider, proven] of [
      ['openai', true],
      ['google', false],
    ] as const)
      test(`a ${provider} call: the message is marked by the server, and its turn asks in the app even with Full Access on`, async () => {
        runtime()
        expect(await getSessionBypass(BOT, OWNER)).toBe(true)
        const sent = await call(provider).send('apaga os arquivos')

        await sent?.done
        const kept = await agentMessages().findOne({ sessionId: BOT, role: 'user' })

        expect(voiceOriginOf(kept?.metadata)).toEqual({ provider, proven })
        expect((kept?.metadata as unknown as { voice: object }).voice).toEqual({ provider, proven })
        expect(during).toEqual([{ here: false, other: true, inputs: [sent?.id ?? ''] }])
        // The turn is over: the switch answers as the person left it, with no wait.
        expect(await getSessionBypass(BOT, OWNER)).toBe(true)
      }, 20_000)

    test('a typed turn keeps the switch, and so does the typed turn that follows a voice one', async () => {
      runtime()
      await turn([await typedMessage('typed-1')], true)
      await (
        await call('google').send('apaga os arquivos')
      )?.done
      await turn([await typedMessage('typed-2')], true)
      expect(during.map((entry) => entry.here)).toEqual([true, false, true])
    }, 20_000)

    test('a request left in the queue keeps its mark however long it waits, and after its call ended: the turn that runs it later asks', async () => {
      const busy = createAgentRun(OWNER, BOT, 'stream-busy')

      agentRuns.set(busy.key, busy)
      let ended = false
      const sent = await call('google').send('apaga os arquivos', () => ended)

      ended = true
      expect(await sent?.done).toBeNull()
      agentRuns.delete(busy.key)
      // In the queue the mark is part of the message itself, as it is written and read back.
      const [waiting] = await listPendingUserMessages(OWNER, BOT)

      expect(voiceOriginOf(JSON.parse(JSON.stringify(waiting?.metadata)))).toEqual({
        provider: 'google',
        proven: false,
      })
      // Nothing of the call is left, and no time limit applies: only the message says where it came from.
      expect(await getSessionBypass(BOT, OWNER)).toBe(true)
      runtime()
      await startQueuedTurn(OWNER, BOT)
      expect(during).toEqual([{ here: false, other: true, inputs: [sent?.id ?? ''] }])
      expect(await getSessionBypass(BOT, OWNER)).toBe(true)
    }, 20_000)

    test('a turn that only took a said request from the queue, beside its own input, is a voice turn too', async () => {
      const busy = createAgentRun(OWNER, BOT, 'stream-busy')

      agentRuns.set(busy.key, busy)
      const sent = await call('openai').send('apaga os arquivos')

      agentRuns.delete(busy.key)
      // A turn that is not the owner typing in the app (a question sent through MCP) folds the queue in.
      await turn([await typedMessage('asked-by-mcp')])
      expect(during).toEqual([
        { here: false, other: true, inputs: ['asked-by-mcp', sent?.id ?? ''] },
      ])
    }, 20_000)

    test('the mark is the server’s: a client cannot send one, and a typed message has none', async () => {
      const typed = await typedMessage('typed-3')
      const forged = parseMessageMetadata({
        ...(typed.metadata as object),
        voice: { provider: 'openai', proven: true },
      })

      expect(forged).toBeDefined()
      expect(voiceOriginOf(forged)).toBeUndefined()
      expect(voiceOriginOf(typed.metadata)).toBeUndefined()
      for (const broken of [
        { voice: true },
        { voice: { provider: 'google' } },
        { voice: null },
        null,
      ])
        expect(voiceOriginOf(broken)).toBeUndefined()
    })
  },
)
