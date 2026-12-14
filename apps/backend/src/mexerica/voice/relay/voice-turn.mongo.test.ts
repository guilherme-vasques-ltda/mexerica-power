// A request said in a live call, from the relay's send to the turn that runs it: the mark the
// server puts on the message, and what a turn with such an input may not do. The real send, queue,
// turn preparation and Full Access switch, against a real MongoDB; only the runtime is a double.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import {
  getSessionBypass,
  initializeSessionBypass,
  setSessionBypass,
} from '@/lib/agent/auto-mode/store'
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
import { settleVoiceTurn, voiceOriginOf } from './origin'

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
      await agentConversations().updateMany(
        { teamId: TEAM },
        { $unset: { voiceTurn: '', voiceBorn: '' } },
      )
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
    const turn = async (
      messages: UIMessage[],
      typed = false,
      extra: Partial<PreviewChatTurnArgs> = {},
    ) => {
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
          ...extra,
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
        // Its run is over, and whatever the runtime goes on with by itself still asks.
        expect(await getSessionBypass(BOT, OWNER)).toBe(false)
        const adopted = createAgentRun(OWNER, BOT, 'stream-adopted', undefined, {
          runtimeOwned: true,
        })

        agentRuns.set(adopted.key, adopted)
        expect(await getSessionBypass(BOT, OWNER)).toBe(false)
        agentRuns.delete(adopted.key)
        // The next turn with nothing said in it answers as the person left the switch.
        await turn([await typedMessage(`typed-after-${provider}`)], true)
        expect(during.at(-1)).toMatchObject({ here: true, other: true })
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
      runtime()
      await startQueuedTurn(OWNER, BOT)
      expect(during).toEqual([{ here: false, other: true, inputs: [sent?.id ?? ''] }])
      expect(await getSessionBypass(BOT, OWNER)).toBe(false)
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

    test('a voice turn that is resumed, on a new run, is still a voice turn', async () => {
      runtime()
      const sent = await call('google').send('apaga os arquivos')

      await sent?.done
      const rows = await agentMessages().find({ sessionId: BOT }).sort({ index: 1 }).toArray()
      const messages = rows.map(
        (row) =>
          ({
            id: row.messageId,
            role: row.role,
            metadata: row.metadata,
            parts: row.parts,
          }) as UIMessage,
      )

      await turn(messages, false, { resume: { reason: 'runtime-restart' } as never })
      expect(during.at(-1)).toMatchObject({ here: false, other: true })
    }, 20_000)

    test('a Task a voice turn opens asks for good: after its parent’s turn ended, after the parent switched modes, until its owner types in it', async () => {
      const task = new ObjectId().toHexString()
      const typedTask = new ObjectId().toHexString()
      const open = async (sessionId: string) => {
        await agentConversations().insertOne({
          sessionId,
          ...scope,
          title: 'Task',
          parentSessionId: BOT,
          firstMessage: '',
          messageCount: 0,
          createdAt: new Date(),
          lastActiveAt: new Date(),
        } as never)
        // As create_thread does for a new thread.
        await initializeSessionBypass(sessionId, OWNER, await getSessionBypass(BOT, OWNER))
      }

      installTurnRunner({
        runAgentForTrigger: async ({ messages }) => {
          await turn(messages)
          await open(task)

          return { status: 'completed' }
        },
      })
      await (
        await call('openai').send('abre uma tarefa e apaga os arquivos')
      )?.done
      expect(await getSessionBypass(task, OWNER)).toBe(false)
      // The parent goes on to a typed turn, in which it opens another Task: that one is not held.
      await turn([await typedMessage('typed-parent')], true)
      expect(await getSessionBypass(BOT, OWNER)).toBe(true)
      await open(typedTask)
      expect(await getSessionBypass(typedTask, OWNER)).toBe(true)
      expect(await getSessionBypass(task, OWNER)).toBe(false)
      // The parent's switch turned off and on again changes nothing for it.
      await setSessionBypass(BOT, OWNER, false)
      await setSessionBypass(BOT, OWNER, true)
      expect(await getSessionBypass(task, OWNER)).toBe(false)
      // A message from its parent is not its owner typing: still held.
      await settleVoiceTurn({ sessionId: task, resumed: false, typedByOwner: false }, [{}])
      expect(await getSessionBypass(task, OWNER)).toBe(false)
      await settleVoiceTurn({ sessionId: task, resumed: false, typedByOwner: true }, [{}])
      expect(await getSessionBypass(task, OWNER)).toBe(true)
      await agentConversations().deleteMany({ sessionId: { $in: [task, typedTask] } })
    }, 20_000)

    test('a call placed in a Task holds that Task, whatever the switch of the Bot above it says', async () => {
      const task = new ObjectId().toHexString()

      await agentConversations().insertOne({
        sessionId: task,
        ...scope,
        title: 'Task',
        parentSessionId: BOT,
        firstMessage: '',
        messageCount: 0,
        createdAt: new Date(),
        lastActiveAt: new Date(),
      } as never)
      expect(await getSessionBypass(task, OWNER)).toBe(true)
      await settleVoiceTurn({ sessionId: task, resumed: false, typedByOwner: false }, [
        { metadata: { voice: { provider: 'google', proven: false } } },
      ])
      expect(await getSessionBypass(task, OWNER)).toBe(false)
      expect(await getSessionBypass(BOT, OWNER)).toBe(true)
      await agentConversations().deleteMany({ sessionId: task })
    })

    test('a voice turn whose mark cannot be written does not start', async () => {
      const said = [{ metadata: { voice: { provider: 'google', proven: false } } }]
      const refused = await settleVoiceTurn(
        { sessionId: 'no-such-conversation', resumed: false, typedByOwner: false },
        said,
      ).catch((error: unknown) => error)

      expect(refused).toMatchObject({ code: 'voice_turn_unmarked' })
      // A turn with nothing said in it has nothing to write, and starts.
      await settleVoiceTurn(
        { sessionId: 'no-such-conversation', resumed: false, typedByOwner: true },
        [{}],
      )
    })

    test('“proven” on the mark allows nothing: a voice turn asks whichever provider heard it', async () => {
      for (const proven of [true, false]) {
        await settleVoiceTurn({ sessionId: BOT, resumed: false, typedByOwner: false }, [
          { metadata: { voice: { provider: 'openai', proven } } },
        ])
        expect(await getSessionBypass(BOT, OWNER)).toBe(false)
      }
      await settleVoiceTurn({ sessionId: BOT, resumed: false, typedByOwner: true }, [{}])
      expect(await getSessionBypass(BOT, OWNER)).toBe(true)
    })
  },
)
