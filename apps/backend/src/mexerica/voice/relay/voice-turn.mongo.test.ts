// A request said in a live call, from the relay's send to the turn that runs it: the mark the
// server puts on the message, and what a turn with such an input may not do. The real send, queue,
// turn preparation and Full Access switch, against a real MongoDB; only the runtime is a double.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { Collection, ObjectId } from 'mongodb'

import { config } from '@/config'

import {
  getSessionBypass,
  initializeSessionBypass,
  setSessionBypass,
} from '@/lib/agent/auto-mode/store'
import { upsertConversationShell } from '@/lib/agent/db/conversations'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { appendTranscriptMessages } from '@/lib/agent/db/transcript'
import * as transcript from '@/lib/agent/db/transcript'
import { attributeAppMessages, createMessageMetadata } from '@/lib/agent/message-attribution'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import {
  buildPendingUserMessage,
  clearPendingUserMessages,
  enqueuePendingUserMessage,
  pendingKey,
} from '@/lib/agent/pending-messages'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { startQueuedTurn } from '@/lib/agent/queued-turn'
import { deliverTaskReport } from '@/lib/agent/task-report-delivery'
import { reportTask, taskReportKey, taskReports } from '@/lib/agent/task-reports'
import * as threadQueue from '@/lib/agent/thread-queue'
import * as pendingQueue from '@/lib/agent/pending-queue'
import * as runStore from '@/lib/agent/run-store'
import { startAgentRunOwnership } from '@/lib/agent/run-store'
import { activeRunKey } from '@/lib/agent/run-store/shared'
import * as identity from '@/lib/identity'
import * as redis from '@/lib/redis'
import { real as shipped, useVoiceEngineList } from '@/lib/test/doubles/voice-engine-list'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import { previewToolModules } from '@/lib/claude-code-preview/preview-tools'
import { closeDb, connectDb, db } from '@/lib/db'
import { bergaRequests } from '@/mexerica/berga/dispatch-store'
import { createBotFromMaker } from '@/mexerica/bot-from-maker'
import { insertedUnsigned, keepsOwnerRequest } from '@/mexerica/owner-typed'
import {
  AFTER_READ,
  guardProjectReads,
  permissionAfterPluginRead,
} from '@/mexerica/plugins/turn-guard'
import { reserveForSteer } from '@/mexerica/steer-claim'
import { preparePreviewTurn } from '@/routes/agent/chat-preview-prepare'
import { persistAcceptedConversationTurn, uiMessagesToTranscript } from '@/routes/agent/transcript'
import { agentRuns, createAgentRun } from '@/routes/agent/run-registry'
import { turnInputMessages } from '@/routes/agent/turn-start-frame'

import { conversationBridge } from './chat'
import { startHeldTurn } from './held-delivery'
import { passVoiceMark, voiceMarked, voiceOriginOf } from './origin'
import { voiceSuspension } from './suspension'
import { settleVoiceTurn } from './voice-turn'
import { BERGA_CALL_INSTRUCTIONS } from './berga-call'
import { voiceCard } from './engines'
import { SAID, sentNote } from './words'

import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'
import type { UIMessage } from 'ai'

const OWNER = new ObjectId().toHexString()
const TEAM = new ObjectId().toHexString()
const BOT = new ObjectId().toHexString()
const OTHER = new ObjectId().toHexString()
const scope = { teamId: TEAM, userId: OWNER }
const MARK = { provider: 'delegated', proven: false }

/** The engines a voice turn may run on in these tests; as shipped, none. */
let open: readonly string[] = ['claude-code']

useVoiceEngineList({ provenVoiceEngines: () => open })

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
          agentRuntime: 'claude-code',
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

    // Through the conversion every stored message goes through.
    const stored = (messages: UIMessage[]) =>
      appendTranscriptMessages({
        sessionId: BOT,
        ...scope,
        title: '',
        firstMessage: '',
        messages: uiMessagesToTranscript(messages) as never,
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

      return prepared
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
      // What the app sends is not where a message's metadata comes from: the server writes its own.
      const forged: UIMessage = {
        ...typed,
        id: 'typed-forged',
        metadata: { ...(typed.metadata as object), voice: { provider: 'openai', proven: true } },
      }
      const sent = [forged]

      await attributeAppMessages(sent, BOT, OWNER, OWNER, false)
      expect(parseMessageMetadata(sent[0]?.metadata)).toBeDefined()
      expect(voiceOriginOf(sent[0]?.metadata)).toBeUndefined()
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
      await settleVoiceTurn(
        { sessionId: task, userId: OWNER, typedByOwner: false, engine: 'claude-code' },
        [{}],
      )
      expect(await getSessionBypass(task, OWNER)).toBe(false)
      await settleVoiceTurn({ sessionId: task, userId: OWNER, typedByOwner: true }, [{}])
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
      await settleVoiceTurn(
        { sessionId: task, userId: OWNER, typedByOwner: false, engine: 'claude-code' },
        [{ metadata: { voice: { provider: 'google', proven: false } } }],
      )
      expect(await getSessionBypass(task, OWNER)).toBe(false)
      expect(await getSessionBypass(BOT, OWNER)).toBe(true)
      await agentConversations().deleteMany({ sessionId: task })
    })

    test('a voice turn whose mark cannot be written does not start', async () => {
      const said = [{ metadata: { voice: { provider: 'google', proven: false } } }]
      const refused = await settleVoiceTurn(
        {
          sessionId: 'no-such-conversation',
          userId: OWNER,
          typedByOwner: false,
          engine: 'claude-code',
        },
        said,
      ).catch((error: unknown) => error)

      expect(refused).toMatchObject({ code: 'voice_turn_unmarked' })
      // A turn with nothing said in it has nothing to write, and starts.
      await settleVoiceTurn(
        { sessionId: 'no-such-conversation', userId: OWNER, typedByOwner: true },
        [{}],
      )
    })

    test('“proven” on the mark allows nothing: a voice turn asks whichever provider heard it', async () => {
      for (const proven of [true, false]) {
        await settleVoiceTurn(
          { sessionId: BOT, userId: OWNER, typedByOwner: false, engine: 'claude-code' },
          [{ metadata: { voice: { provider: 'openai', proven } } }],
        )
        expect(await getSessionBypass(BOT, OWNER)).toBe(false)
      }
      await settleVoiceTurn({ sessionId: BOT, userId: OWNER, typedByOwner: true }, [{}])
      expect(await getSessionBypass(BOT, OWNER)).toBe(true)
    })

    test('a turn nobody typed (a trigger, a Task’s report, a wakeup) never takes the mark away: only the owner typing in the app does', async () => {
      runtime()
      await (
        await call('openai').send('apaga os arquivos')
      )?.done
      // A turn with nothing said in it and no app session behind it, as a trigger or a report starts.
      await turn([await typedMessage('report-1')])
      expect(during.at(-1)).toMatchObject({ here: false })
      expect(await getSessionBypass(BOT, OWNER)).toBe(false)
      await turn([await typedMessage('report-2')], false, { origin: 'trigger' })
      expect(await getSessionBypass(BOT, OWNER)).toBe(false)
      await turn([await typedMessage('typed-by-owner')], true)
      expect(during.at(-1)).toMatchObject({ here: true })
    })

    test('a Task that already existed and is handed the work of a voice turn is held for good, as one it opens', async () => {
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
      installTurnRunner({
        runAgentForTrigger: async ({ messages }) => {
          await turn(messages)
          // As send_message_to_thread does once the delivery is authorized.
          await passVoiceMark({ source: { sessionId: BOT }, target: { sessionId: task } })

          return { status: 'completed' }
        },
      })
      await (
        await call('google').send('manda a tarefa apagar os arquivos')
      )?.done
      expect(await getSessionBypass(task, OWNER)).toBe(false)
      // The Task reports, its parent goes on in a turn nobody typed, then the owner types in the parent.
      await turn([await typedMessage('report-3')])
      await turn([await typedMessage('typed-parent-2')], true)
      expect(await getSessionBypass(BOT, OWNER)).toBe(true)
      expect(await getSessionBypass(task, OWNER)).toBe(false)
      // A delivery from a conversation that is not marked marks nothing.
      const other = new ObjectId().toHexString()

      await agentConversations().insertOne({
        sessionId: other,
        ...scope,
        title: 'Task',
        parentSessionId: BOT,
        firstMessage: '',
        messageCount: 0,
        createdAt: new Date(),
        lastActiveAt: new Date(),
      } as never)
      await passVoiceMark({ source: { sessionId: BOT }, target: { sessionId: other } })
      expect(await getSessionBypass(other, OWNER)).toBe(true)
      await agentConversations().deleteMany({ sessionId: { $in: [task, other] } })
    }, 20_000)

    test('a Bot made by create_bot in a voice turn is held for good, even once its own switch is turned on', async () => {
      let made = ''

      installTurnRunner({
        runAgentForTrigger: async ({ messages }) => {
          await turn(messages)
          // As create_bot does: never more access than its maker has now.
          const bot = await createBotFromMaker(
            { sessionId: BOT },
            OWNER,
            TEAM,
            await getSessionBypass(BOT, OWNER),
            {
              source: { via: 'create_bot', sessionId: BOT },
              credentialAccess: null,
              agentRuntime: 'claude-code',
              runtimeId: 'rt_test',
              runtimeLabel: 'Test',
              title: 'Made',
            } as never,
          )

          made = bot.sessionId

          return { status: 'completed' }
        },
      })
      await (
        await call('openai').send('cria um Bot e manda ele apagar os arquivos')
      )?.done
      expect(made).not.toBe('')
      expect(await getSessionBypass(made, OWNER)).toBe(false)
      await turn([await typedMessage('typed-parent-3')], true)
      await setSessionBypass(made, OWNER, true)
      expect(await getSessionBypass(made, OWNER)).toBe(false)
      // The owner types in the new Bot itself: from then on its switch is its own.
      await settleVoiceTurn({ sessionId: made, userId: OWNER, typedByOwner: true }, [{}])
      expect(await getSessionBypass(made, OWNER)).toBe(true)
      // A Bot made in a typed turn is not held.
      const plain = await createBotFromMaker({ sessionId: BOT }, OWNER, TEAM, true, {
        source: { via: 'create_bot', sessionId: BOT },
        credentialAccess: null,
        agentRuntime: 'claude-code',
        runtimeId: 'rt_test',
        runtimeLabel: 'Test',
        title: 'Plain',
      } as never)

      expect(await getSessionBypass(plain.sessionId, OWNER)).toBe(true)
      await agentConversations().deleteMany({ sessionId: { $in: [made, plain.sessionId] } })
    }, 20_000)

    /** The database stops answering the read of the mark, and only that read. */
    const markUnreadable = () => {
      const proto = Collection.prototype as unknown as {
        findOne: (this: unknown, ...args: unknown[]) => Promise<unknown>
      }
      const read = proto.findOne

      proto.findOne = function (...args) {
        const projection = (args[1] as { projection?: Record<string, unknown> } | undefined)
          ?.projection

        return projection?.voiceTurn
          ? Promise.reject(new Error('database unavailable'))
          : read.apply(this, args)
      }

      return () => {
        proto.findOne = read
      }
    }

    test('a mark that cannot be read is never "not marked": Full Access, a delivery and a new Bot are all refused', async () => {
      expect(await getSessionBypass(OTHER, OWNER)).toBe(true)
      const bots = await agentConversations().countDocuments({ teamId: TEAM })
      const restore = markUnreadable()

      try {
        // The switch is on and stored, and still nothing answers "Full Access".
        await expect(getSessionBypass(OTHER, OWNER)).rejects.toThrow('database unavailable')
        await expect(getSessionBypass(BOT, OWNER)).rejects.toThrow('database unavailable')
        // Work handed to another conversation does not go through.
        await expect(
          passVoiceMark({ source: { sessionId: BOT }, target: { sessionId: OTHER } }),
        ).rejects.toThrow('database unavailable')
        // A conversation opened under this one does not get a switch of its own.
        await expect(initializeSessionBypass(OTHER, OWNER, true)).rejects.toThrow(
          'database unavailable',
        )
        // No Bot is made by a turn whose origin cannot be told.
        await expect(
          createBotFromMaker({ sessionId: BOT }, OWNER, TEAM, true, {
            source: { via: 'create_bot', sessionId: BOT },
            credentialAccess: null,
            agentRuntime: 'claude-code',
            runtimeId: 'rt_test',
            runtimeLabel: 'Test',
            title: 'Unreadable',
          } as never),
        ).rejects.toThrow('database unavailable')
      } finally {
        restore()
      }
      expect(await agentConversations().countDocuments({ teamId: TEAM })).toBe(bots)
      expect(
        await agentConversations().countDocuments({ sessionId: OTHER, voiceBorn: true } as never),
      ).toBe(0)
      // Once it answers again, what is stored decides as before.
      expect(await getSessionBypass(OTHER, OWNER)).toBe(true)
    }, 20_000)

    test('a mark that cannot be written stops the delivery and the turn', async () => {
      await agentConversations().updateOne(
        { sessionId: BOT },
        { $set: { voiceTurn: { proven: false } } },
      )
      const spy = spyOn(Collection.prototype, 'updateOne').mockRejectedValue(
        new Error('database unavailable'),
      )

      try {
        await expect(
          passVoiceMark({ source: { sessionId: BOT }, target: { sessionId: OTHER } }),
        ).rejects.toThrow('database unavailable')
        await expect(
          settleVoiceTurn(
            { sessionId: OTHER, userId: OWNER, typedByOwner: false, engine: 'claude-code' },
            [{ metadata: { voice: { provider: 'google', proven: false } } }],
          ),
        ).rejects.toThrow('database unavailable')
      } finally {
        spy.mockRestore()
      }
      expect(
        await agentConversations().countDocuments({ sessionId: OTHER, voiceBorn: true } as never),
      ).toBe(0)
      expect(await getSessionBypass(BOT, OWNER)).toBe(false)
    }, 20_000)

    const newBot = (title: string) =>
      createBotFromMaker({ sessionId: BOT }, OWNER, TEAM, true, {
        source: { via: 'create_bot', sessionId: BOT },
        credentialAccess: null,
        agentRuntime: 'claude-code',
        runtimeId: 'rt_test',
        runtimeLabel: 'Test',
        title,
      } as never)
    const newTask = (sessionId: string) =>
      upsertConversationShell({
        sessionId,
        ...scope,
        title: 'Task',
        firstMessage: 'work',
        source: 'agent.thread',
        parentSessionId: BOT,
        agentRuntime: 'claude-code',
        runtimeId: 'rt_test',
        runtimeLabel: 'Test',
      })
    const held = (sessionId: string) =>
      agentConversations().countDocuments({ sessionId, voiceBorn: true } as never)

    test('a Bot or a Task a voice turn opens has the mark from its first write, and none exists when that write fails', async () => {
      await settleVoiceTurn(
        { sessionId: BOT, userId: OWNER, typedByOwner: false, engine: 'claude-code' },
        [{ metadata: { voice: { provider: 'google', proven: false } } }],
      )
      const before = await agentConversations().countDocuments({ teamId: TEAM })
      const task = new ObjectId().toHexString()
      const writes = spyOn(Collection.prototype, 'updateOne')
      const bot = await newBot('Born held')

      await newTask(task)
      // The very write that creates each of them carries the mark: there is no write before it.
      const created = writes.mock.calls.filter(([filter]) =>
        [bot.sessionId, task].includes((filter as { sessionId?: string }).sessionId!),
      )

      writes.mockRestore()
      expect(created.length).toBeGreaterThanOrEqual(2)
      for (const sessionId of [bot.sessionId, task]) {
        const first = created.find(
          ([filter]) => (filter as { sessionId?: string }).sessionId === sessionId,
        )

        expect(first?.[1]).toMatchObject({ $setOnInsert: { voiceBorn: true } })
        expect(await held(sessionId)).toBe(1)
        await setSessionBypass(bot.sessionId, OWNER, true)
        expect(await getSessionBypass(sessionId, OWNER)).toBe(false)
      }
      // The write that would create them does not conclude: nothing is left behind to be used.
      const failing = spyOn(Collection.prototype, 'updateOne').mockRejectedValue(
        new Error('database unavailable'),
      )
      const lost = new ObjectId().toHexString()

      try {
        await expect(newBot('Never made')).rejects.toThrow('database unavailable')
        await expect(newTask(lost)).rejects.toThrow('database unavailable')
      } finally {
        failing.mockRestore()
      }
      expect(await agentConversations().countDocuments({ teamId: TEAM })).toBe(before + 2)
      expect(await agentConversations().countDocuments({ sessionId: lost })).toBe(0)
      // Its origin cannot be read: not created either.
      const restore = markUnreadable()

      try {
        await expect(newTask(lost)).rejects.toThrow('database unavailable')
      } finally {
        restore()
      }
      expect(await agentConversations().countDocuments({ sessionId: lost })).toBe(0)
      // The parent's turn is over and its owner typed there: what it opened stays held.
      await settleVoiceTurn({ sessionId: BOT, userId: OWNER, typedByOwner: true }, [{}])
      expect(await getSessionBypass(BOT, OWNER)).toBe(true)
      expect(await getSessionBypass(bot.sessionId, OWNER)).toBe(false)
      expect(await getSessionBypass(task, OWNER)).toBe(false)
      // Typed work opens conversations as before, with no mark.
      const plainTask = new ObjectId().toHexString()
      const plain = await newBot('Plain again')

      await newTask(plainTask)
      expect(await held(plain.sessionId)).toBe(0)
      expect(await held(plainTask)).toBe(0)
      expect(await getSessionBypass(plain.sessionId, OWNER)).toBe(true)
      expect(await getSessionBypass(plainTask, OWNER)).toBe(true)
      await agentConversations().deleteMany({
        sessionId: { $in: [bot.sessionId, task, plain.sessionId, plainTask] },
      })
    }, 20_000)

    const say = () =>
      settleVoiceTurn(
        { sessionId: BOT, userId: OWNER, typedByOwner: false, engine: 'claude-code' },
        [{ metadata: { voice: { provider: 'google', proven: false } } }],
      )
    const typeIn = (sessionId: string) =>
      settleVoiceTurn({ sessionId, userId: OWNER, streamId: 'typed', typedByOwner: true }, [{}])
    const handOn = () => passVoiceMark({ source: { sessionId: BOT }, target: { sessionId: OTHER } })

    test('work a voice turn hands on carries the mark itself: the owner typing there first does not free it', async () => {
      expect((await handOn()).voice).toEqual({})
      await say()
      const { voice } = await handOn()

      expect(voiceOriginOf(voice)).toEqual({ provider: 'delegated', proven: false })
      // It waits in the queue, and the owner types in that conversation before it runs.
      const waiting = buildPendingUserMessage({
        renderedText: 'do the work',
        metadata: voice as never,
        source: 'agent.thread',
        actorUserId: OWNER,
      })

      await enqueuePendingUserMessage(OWNER, OTHER, waiting)
      try {
        await typeIn(OTHER)
        expect(await getSessionBypass(OTHER, OWNER)).toBe(false)
      } finally {
        await clearPendingUserMessages(OWNER, OTHER)
      }
      // Worst case: the conversation's own mark is gone by the time the work runs.
      await agentConversations().updateOne(
        { sessionId: OTHER },
        { $unset: { voiceTurn: '', voiceBorn: '' } },
      )
      expect(await getSessionBypass(OTHER, OWNER)).toBe(true)
      await settleVoiceTurn(
        { sessionId: OTHER, userId: OWNER, typedByOwner: false, engine: 'claude-code' },
        [waiting],
      )
      expect(await getSessionBypass(OTHER, OWNER)).toBe(false)
    }, 20_000)

    test('a mark written while the owner’s typed turn is being prepared is not taken away with the old one', async () => {
      await say()
      await handOn()
      // Between that turn's read of the conversation and its write, more work is handed on.
      const between = spyOn(pendingQueue, 'listPendingUserMessages').mockImplementation(
        async () => {
          await handOn()

          return []
        },
      )

      try {
        await typeIn(OTHER)
      } finally {
        between.mockRestore()
      }
      expect(await held(OTHER)).toBe(1)
      expect(await getSessionBypass(OTHER, OWNER)).toBe(false)
      // The same on a conversation that had no mark when the typed turn read it.
      await agentConversations().updateOne(
        { sessionId: OTHER },
        { $unset: { voiceTurn: '', voiceBorn: '', voiceSeq: '' } },
      )
      const first = spyOn(pendingQueue, 'listPendingUserMessages').mockImplementation(async () => {
        await handOn()

        return []
      })

      try {
        await typeIn(OTHER)
      } finally {
        first.mockRestore()
      }
      expect(await getSessionBypass(OTHER, OWNER)).toBe(false)
      // With nothing written meanwhile, the owner typing lifts it as before.
      await typeIn(OTHER)
      expect(await getSessionBypass(OTHER, OWNER)).toBe(true)
    }, 20_000)

    test('work handed on runs as a voice turn through the real start of its turn, idle or queued, and unmarked work does not', async () => {
      runtime()
      const target = await agentConversations().findOne({ sessionId: BOT })
      const deliver = (messageId: string) =>
        startHeldTurn(
          { userId: OWNER, teamId: TEAM, targetSessionId: BOT, messageId, locale: 'pt-BR' },
          target as never,
          'do the work',
          'agent.thread',
          {
            version: 1,
            sender: { type: 'agent', id: OTHER, displayName: 'Other' },
            source: 'agent.thread',
            sourceSessionId: OTHER,
            sentAt: new Date().toISOString(),
          },
        )
      // Its sender is on no voice turn: the work runs as it always did.
      const plain = await deliver('plain-work')

      expect(plain.status).toBe('started')
      await plain.run
      expect(during.at(-1)).toMatchObject({ here: true, inputs: ['plain-work'] })
      expect(await held(BOT)).toBe(0)
      // Its sender is on one, and the target is idle.
      await agentConversations().updateOne(
        { sessionId: OTHER },
        { $set: { voiceTurn: { proven: false } } },
      )
      await (
        await deliver('held-idle')
      ).run
      expect(during.at(-1)?.here).toBe(false)
      expect(during.at(-1)?.inputs).toContain('held-idle')
      const kept = await agentMessages().findOne({ sessionId: BOT, messageId: 'held-idle' })

      expect(voiceOriginOf(kept?.metadata)).toEqual({ provider: 'delegated', proven: false })
      // The target is busy: the work waits, the owner types there meanwhile, and it is still held.
      await agentConversations().updateOne(
        { sessionId: BOT },
        { $unset: { voiceTurn: '', voiceBorn: '' } },
      )
      const busy = createAgentRun(OWNER, BOT, 'stream-busy')

      agentRuns.set(busy.key, busy)
      expect((await deliver('held-queued')).status).toBe('queued')
      agentRuns.delete(busy.key)
      const [waiting] = await listPendingUserMessages(OWNER, BOT)

      expect(voiceOriginOf(JSON.parse(JSON.stringify(waiting?.metadata)))).toEqual({
        provider: 'delegated',
        proven: false,
      })
      await turn([await typedMessage('typed-before-work')], true)
      expect(during.at(-1)).toMatchObject({ here: false })
      // Even with the conversation's own mark taken away, the turn that runs the work is a voice turn.
      await agentConversations().updateOne(
        { sessionId: BOT },
        { $unset: { voiceTurn: '', voiceBorn: '' } },
      )
      await startQueuedTurn(OWNER, BOT)
      expect(during.at(-1)?.here).toBe(false)
      expect(during.at(-1)?.inputs).toContain('held-queued')
      // A mark that cannot be read: the work does not start, and nothing is queued.
      const restore = markUnreadable()

      try {
        await expect(deliver('unreadable')).rejects.toThrow('database unavailable')
      } finally {
        restore()
      }
      expect(await listPendingUserMessages(OWNER, BOT)).toEqual([])
      expect(
        await agentMessages().countDocuments({ sessionId: BOT, messageId: 'unreadable' }),
      ).toBe(0)
    }, 30_000)

    test('a step of a request the Berga made while held is born held and starts as a voice turn, though the Bot above it and its sender are free', async () => {
      runtime()
      const key = (n: number) => `berga:${'c'.repeat(16)}:${'d'.repeat(24)}:${String(n)}`
      const task = new ObjectId().toHexString()
      const plainTask = new ObjectId().toHexString()
      const request = (id: string, steps: string[], voice?: true) =>
        bergaRequests().insertOne({
          _id: id,
          ...scope,
          originSessionId: OTHER,
          ...(voice ? { voice } : {}),
          steps: steps.map((sessionId, index) => ({ sessionId, key: key(index), botId: BOT })),
        } as never)
      const step = (sessionId: string, n: number) =>
        upsertConversationShell({
          sessionId,
          ...scope,
          title: 'Step',
          firstMessage: 'work',
          source: 'agent.thread',
          parentSessionId: BOT,
          delegation: { requestId: key(n), promptHash: 'h' },
          agentRuntime: 'claude-code',
          runtimeId: 'rt_test',
          runtimeLabel: 'Test',
        })

      /** The read of the Berga's request fails, and no other. */
      const requestUnreadable = () => {
        const proto = Collection.prototype as unknown as {
          findOne: (this: unknown, ...args: unknown[]) => Promise<unknown>
        }
        const read = proto.findOne

        proto.findOne = function (...args) {
          return Object.hasOwn((args[0] ?? {}) as object, 'steps.sessionId')
            ? Promise.reject(new Error('database unavailable'))
            : read.apply(this, args)
        }

        return () => {
          proto.findOne = read
        }
      }

      try {
        // The Bot the steps run under is on no voice turn, and neither is the chat that asked by now.
        expect(await voiceMarked(BOT)).toBe(false)
        await request('held-request', [task, BOT], true)
        await request('plain-request', [plainTask])
        const writes = spyOn(Collection.prototype, 'updateOne')

        await step(task, 0)
        const first = writes.mock.calls.find(
          ([filter]) => (filter as { sessionId?: string }).sessionId === task,
        )

        writes.mockRestore()
        // The very write that creates the step carries the mark, and it never runs in Full Access.
        expect(first?.[1]).toMatchObject({ $setOnInsert: { voiceBorn: true } })
        expect(await held(task)).toBe(1)
        expect(await getSessionBypass(task, OWNER)).toBe(false)
        // A step of a request made by a typed turn is opened as it always was.
        await step(plainTask, 0)
        expect(await held(plainTask)).toBe(0)
        // A key that only looks like a step of a held request names no step of it: no mark.
        const stray = new ObjectId().toHexString()

        await step(stray, 0)
        expect(await held(stray)).toBe(0)
        // The request cannot be read: the step is not created.
        const lost = new ObjectId().toHexString()
        const failing = requestUnreadable()

        try {
          await expect(step(lost, 0)).rejects.toThrow('database unavailable')
        } finally {
          failing()
        }
        expect(await agentConversations().countDocuments({ sessionId: lost })).toBe(0)
        // Its launch, sent by the free Bot: the message is marked and the turn that runs it is a voice turn.
        const target = await agentConversations().findOne({ sessionId: BOT })
        const launch = (messageId: string) =>
          startHeldTurn(
            { userId: OWNER, teamId: TEAM, targetSessionId: BOT, messageId, locale: 'pt-BR' },
            target as never,
            'do the step',
            'agent.thread',
            {
              version: 1,
              sender: { type: 'agent', id: OTHER, displayName: 'Other' },
              source: 'agent.thread',
              sourceSessionId: OTHER,
              sentAt: new Date().toISOString(),
            },
          )

        expect(await voiceMarked(OTHER)).toBe(false)
        await (
          await launch('step-launch')
        ).run
        expect(during.at(-1)?.here).toBe(false)
        expect(during.at(-1)?.inputs).toContain('step-launch')
        const kept = await agentMessages().findOne({ sessionId: BOT, messageId: 'step-launch' })

        expect(voiceOriginOf(kept?.metadata)).toEqual(MARK)
        expect(await held(BOT)).toBe(1)
        // A retry is launched the same way, and is marked again.
        await (
          await launch('step-retry')
        ).run
        expect(
          voiceOriginOf(
            (await agentMessages().findOne({ sessionId: BOT, messageId: 'step-retry' }))?.metadata,
          ),
        ).toEqual(MARK)
        // Whether it is such a step cannot be read: it does not start, and nothing is kept.
        const unreadable = requestUnreadable()

        try {
          await expect(launch('step-unreadable')).rejects.toThrow('database unavailable')
        } finally {
          unreadable()
        }
        expect(
          await agentMessages().countDocuments({ sessionId: BOT, messageId: 'step-unreadable' }),
        ).toBe(0)
      } finally {
        await bergaRequests().deleteMany({ _id: { $in: ['held-request', 'plain-request'] } })
        await agentConversations().deleteMany({ teamId: TEAM, parentSessionId: BOT, title: 'Step' })
      }
    }, 30_000)

    test('a report from a Task a live call started is held in the conversation above it, even once that one’s mark was lifted; a plain report is not', async () => {
      runtime()
      const member = spyOn(identity, 'getTeamMembership').mockResolvedValue({
        role: 'MEMBER',
      } as never)
      const task = new ObjectId().toHexString()
      const report = async (id: string) => {
        await taskReports().insertOne({
          _id: id,
          ...scope,
          sessionId: task,
          parentSessionId: BOT,
          reportId: id,
          status: 'done',
          summary: 'finished',
          createdAt: new Date(),
        })
        await deliverTaskReport(id)

        return taskReports().findOne({ _id: id })
      }

      try {
        await newTask(task)
        // A Task nobody started from a call: its report runs above it as it always did.
        const plain = `plain-${task}`

        expect((await report(plain))?.deliveredAt).toBeInstanceOf(Date)
        expect(during.at(-1)?.here).toBe(true)
        expect(during.at(-1)?.inputs).toContain(`task-report-${plain}`)
        expect(await held(BOT)).toBe(0)
        // The Task is held, and the conversation above it has no mark left (its owner typed there).
        await agentConversations().updateOne({ sessionId: task }, { $set: { voiceBorn: true } })
        expect(await getSessionBypass(BOT, OWNER)).toBe(true)
        const kept = `held-${task}`

        expect((await report(kept))?.deliveredAt).toBeInstanceOf(Date)
        expect(during.at(-1)?.here).toBe(false)
        expect(during.at(-1)?.inputs).toContain(`task-report-${kept}`)
        const stored = await agentMessages().findOne({
          sessionId: BOT,
          messageId: `task-report-${kept}`,
        })

        expect(voiceOriginOf(stored?.metadata)).toEqual(MARK)
        // A mark that cannot be read: the report is not delivered, and stays to be tried again.
        const lost = `lost-${task}`
        const restore = markUnreadable()

        try {
          await taskReports().insertOne({
            _id: lost,
            ...scope,
            sessionId: task,
            parentSessionId: BOT,
            reportId: lost,
            status: 'done',
            summary: 'finished',
            createdAt: new Date(),
          })
          await expect(deliverTaskReport(lost)).rejects.toThrow('database unavailable')
        } finally {
          restore()
        }
        expect((await taskReports().findOne({ _id: lost }))?.deliveredAt).toBeUndefined()
      } finally {
        member.mockRestore()
        await taskReports().deleteMany({ sessionId: task })
        await agentConversations().deleteOne({ sessionId: task })
      }
    }, 30_000)

    test('a report keeps the mark its Task had when it was recorded: the owner typing in the Task before it is delivered does not free it', async () => {
      runtime()
      const member = spyOn(identity, 'getTeamMembership').mockResolvedValue({
        role: 'MEMBER',
      } as never)
      // The report waits to be delivered: nothing takes it from the queue but this test.
      const queue = spyOn(threadQueue, 'enqueueTaskReport').mockResolvedValue(undefined as never)
      const tasks: string[] = []
      const done = { reportId: 'done-1', status: 'done' as const, summary: 'finished' }
      const recorded = async (mark?: object) => {
        const task = new ObjectId().toHexString()

        tasks.push(task)
        await newTask(task)
        if (mark) await agentConversations().updateOne({ sessionId: task }, { $set: mark })
        await reportTask(OWNER, TEAM, task, done)

        return { task, id: taskReportKey(OWNER, TEAM, task, done.reportId) }
      }

      try {
        for (const mark of [{ voiceTurn: { proven: false } }, { voiceBorn: true }]) {
          const { task, id } = await recorded(mark)

          expect(voiceOriginOf(await taskReports().findOne({ _id: id }))).toEqual(MARK)
          // Its owner types in the Task before the report is delivered: the Task is free again.
          await typeIn(task)
          expect(await getSessionBypass(task, OWNER)).toBe(true)
          expect(await getSessionBypass(BOT, OWNER)).toBe(true)
          // A retry of the same report changes nothing of what was first recorded.
          await reportTask(OWNER, TEAM, task, done)
          expect(voiceOriginOf(await taskReports().findOne({ _id: id }))).toEqual(MARK)
          await deliverTaskReport(id)
          expect(during.at(-1)?.here).toBe(false)
          expect(during.at(-1)?.inputs).toContain(`task-report-${id}`)
          const stored = await agentMessages().findOne({
            sessionId: BOT,
            messageId: `task-report-${id}`,
          })

          expect(voiceOriginOf(stored?.metadata)).toEqual(MARK)
          expect(await held(BOT)).toBe(1)
          await agentConversations().updateOne(
            { sessionId: BOT },
            { $unset: { voiceTurn: '', voiceBorn: '' } },
          )
        }
        // A Task nobody started from a call: nothing is recorded with its report, and it runs as before.
        // (No reply was stored here in between, so the reports above would still count as inputs.)
        await agentMessages().deleteMany({ sessionId: BOT })
        const plain = await recorded()

        expect(voiceOriginOf(await taskReports().findOne({ _id: plain.id }))).toBeUndefined()
        await typeIn(plain.task)
        await deliverTaskReport(plain.id)
        expect(during.at(-1)?.here).toBe(true)
        expect(during.at(-1)?.inputs).toContain(`task-report-${plain.id}`)
        expect(await held(BOT)).toBe(0)
        // A mark that cannot be read when the report is made: no report is recorded without it.
        const unread = new ObjectId().toHexString()

        tasks.push(unread)
        await newTask(unread)
        const restore = markUnreadable()

        try {
          await expect(reportTask(OWNER, TEAM, unread, done)).rejects.toThrow(
            'database unavailable',
          )
        } finally {
          restore()
        }
        expect(await taskReports().countDocuments({ sessionId: unread })).toBe(0)
      } finally {
        member.mockRestore()
        queue.mockRestore()
        await taskReports().deleteMany({ sessionId: { $in: tasks } })
        await agentConversations().deleteMany({ sessionId: { $in: tasks } })
      }
    }, 30_000)

    /** The store all replicas share, switched on for one test. */
    const sharedStore = () => {
      const was = config.redis.enabled

      config.redis.enabled = true

      return () => {
        config.redis.enabled = was
      }
    }

    test('a shared store that does not answer is not "nothing runs": the owner typing lifts nothing until it answers', async () => {
      await say()
      await handOn()
      const off = sharedStore()
      // As the real adapter does on an error or a timeout: no exception, just null, for every read.
      const silent = spyOn(redis, 'withRedis').mockResolvedValue(null)

      try {
        await typeIn(OTHER)
        expect(await getSessionBypass(OTHER, OWNER)).toBe(false)
        // It answers, and what it says counts: a run another replica holds, then marked work waiting.
        const answers = (run: (string | null)[], queue: string[]) =>
          silent.mockImplementation(((op: (client: unknown) => unknown) =>
            op({ hmget: async () => run, lrange: async () => queue })) as never)

        answers(['stream-elsewhere'], [])
        await typeIn(OTHER)
        expect(await getSessionBypass(OTHER, OWNER)).toBe(false)
        answers([null], [JSON.stringify({ renderedText: 'x', metadata: { voice: MARK } })])
        await typeIn(OTHER)
        expect(await getSessionBypass(OTHER, OWNER)).toBe(false)
        answers([null], ['not a message'])
        await typeIn(OTHER)
        expect(await getSessionBypass(OTHER, OWNER)).toBe(false)
        // It answers that nothing runs and nothing waits (its own run does not count): lifted.
        answers(['typed'], [JSON.stringify({ renderedText: 'typed by a teammate' })])
        await typeIn(OTHER)
        expect(await getSessionBypass(OTHER, OWNER)).toBe(true)
      } finally {
        silent.mockRestore()
        off()
      }
    }, 20_000)

    test('with no shared store there is one process: nothing else running here lifts the mark', async () => {
      expect(config.redis.enabled).toBe(false)
      await say()
      await handOn()
      const calls = spyOn(redis, 'withRedis')

      try {
        await typeIn(OTHER)
      } finally {
        calls.mockRestore()
      }
      expect(await getSessionBypass(OTHER, OWNER)).toBe(true)
    }, 20_000)

    // With a real Redis behind a real Sentinel, when ATLAS_REDIS_SENTINELS points at one.
    test.skipIf(config.redis.sentinels.length === 0)(
      'on the real shared store: a run another replica holds and marked work in the queue keep the mark, an empty store lifts it',
      async () => {
        await say()
        await handOn()
        const off = sharedStore()
        // Not in this process's runs: only the store knows of it.
        const release = startAgentRunOwnership(OWNER, OTHER, 'stream-elsewhere')
        const active = () => redis.withRedis((c) => c.hget(activeRunKey(OWNER, OTHER), 'streamId'))

        try {
          for (let i = 0; i < 50 && (await active()) !== 'stream-elsewhere'; i++)
            await Bun.sleep(20)
          expect(await active()).toBe('stream-elsewhere')
          await typeIn(OTHER)
          expect(await getSessionBypass(OTHER, OWNER)).toBe(false)
        } finally {
          release()
        }
        for (let i = 0; i < 50 && (await active()) !== null; i++) await Bun.sleep(20)
        expect(await active()).toBeNull()
        // Marked work waits in the queue all replicas read.
        const waiting = buildPendingUserMessage({
          renderedText: 'do the work',
          metadata: { voice: MARK } as never,
          source: 'agent.thread',
          actorUserId: OWNER,
        })

        await enqueuePendingUserMessage(OWNER, OTHER, waiting)
        try {
          expect(await redis.withRedis((c) => c.llen(pendingKey(OWNER, OTHER)))).toBe(1)
          await typeIn(OTHER)
          expect(await getSessionBypass(OTHER, OWNER)).toBe(false)
        } finally {
          await clearPendingUserMessages(OWNER, OTHER)
        }
        // The store answers, and has nothing: the owner typing lifts the mark.
        await typeIn(OTHER)
        expect(await getSessionBypass(OTHER, OWNER)).toBe(true)
        off()
      },
      30_000,
    )

    test('the mark is kept by the real conversion that stores a message, said or handed on, and read back on a retry', async () => {
      for (const [id, source, mark] of [
        ['said-stored', 'nuphos', { provider: 'google', proven: false }],
        ['handed-stored', 'agent.thread', MARK],
        ['typed-stored', 'nuphos', undefined],
      ] as const) {
        const metadata = {
          ...(source === 'nuphos'
            ? await createMessageMetadata(OWNER, 'nuphos')
            : {
                version: 1 as const,
                sender: { type: 'agent' as const, id: OTHER, displayName: 'Other' },
                source,
                sourceSessionId: OTHER,
                sentAt: new Date().toISOString(),
              }),
          ...(mark ? { voice: mark } : {}),
        }

        // As a turn is accepted: stored through the conversion before it is prepared.
        await persistAcceptedConversationTurn({
          sessionId: BOT,
          ...scope,
          messages: [{ id, role: 'user', metadata, parts: [{ type: 'text', text: 'work' }] }],
          firstMessage: '',
          locale: 'pt-BR',
          credentialAccess: undefined,
        })
        const kept = await agentMessages().findOne({ sessionId: BOT, messageId: id })

        expect(kept?.metadata).toBeDefined()
        expect(voiceOriginOf(kept?.metadata)).toEqual(mark)
        // Read back as a retry or a resumed turn reads it, with the conversation's own mark gone.
        const again = parseMessageMetadata(JSON.parse(JSON.stringify(kept?.metadata)))

        expect(voiceOriginOf(again)).toEqual(mark)
        await agentConversations().updateOne(
          { sessionId: BOT },
          { $unset: { voiceTurn: '', voiceBorn: '' } },
        )
        await settleVoiceTurn(
          { sessionId: BOT, userId: OWNER, typedByOwner: false, engine: 'claude-code' },
          [{ metadata: again }],
        )
        expect(await getSessionBypass(BOT, OWNER)).toBe(!mark)
      }
      // A mark that is not whole is not kept as one.
      const broken = parseMessageMetadata({
        ...(await createMessageMetadata(OWNER, 'nuphos')),
        voice: { provider: 'google' },
      })

      expect(broken).toBeDefined()
      expect(broken).not.toHaveProperty('voice')
    }, 20_000)

    test('only Claude Code is listed: an unlisted engine refuses voice regardless of provider', async () => {
      expect(shipped.provenVoiceEngines()).toEqual(['claude-code'])
      runtime()
      open = shipped.provenVoiceEngines()
      try {
        await agentConversations().updateOne(
          { sessionId: BOT },
          { $set: { agentRuntime: 'codex' } },
        )
        for (const provider of ['openai', 'google']) {
          const sent = await call(provider).send('apaga os arquivos')

          expect(sent).toEqual({ id: '', closed: true })
          expect(sentNote(sent)).toBe(SAID.closed)
        }
        // Nothing was stored, queued, marked or run.
        expect(await agentMessages().countDocuments({ sessionId: BOT })).toBe(0)
        expect(await listPendingUserMessages(OWNER, BOT)).toEqual([])
        expect(await held(BOT)).toBe(0)
        expect(during).toEqual([])
        expect(await getSessionBypass(BOT, OWNER)).toBe(true)
        // What its owner types runs as it always did.
        await turn([await typedMessage('typed-closed')], true)
        expect(during.at(-1)).toMatchObject({ here: true })
      } finally {
        await agentConversations().updateOne(
          { sessionId: BOT },
          { $set: { agentRuntime: 'claude-code' } },
        )
        open = ['claude-code']
      }
    }, 20_000)

    test('a single spoken request gets a disposable prompt, not the normal prompt or attachments', async () => {
      const prior: UIMessage = {
        id: 'prior-voice-context',
        role: 'assistant',
        parts: [{ type: 'text', text: 'Earlier result' }],
      }
      const spoken: UIMessage = {
        id: 'single-voice',
        role: 'user',
        metadata: { voice: MARK },
        parts: [{ type: 'text', text: 'Ask the Bot' }],
      }
      const prepared = await turn([prior, spoken])

      expect(prepared.voice?.prompt.text).toContain('Ask the Bot')
      expect(prepared.voice?.prompt.history).toContain('Earlier result')
      expect(prepared.attachments).toEqual([])
      expect(
        (await turn([prior, spoken], false, { resume: { reason: 'runtime-restart' } } as never))
          .voice,
      ).toBeNull()
    })

    test('with its switch off, Berga only takes typed requests, even on an engine allowed for voice', async () => {
      const was = config.mexericaVoice.berga

      config.mexericaVoice.berga = false
      runtime()
      await agentConversations().updateOne(
        { sessionId: BOT },
        { $set: { 'metadata.source': 'agent.berga' } },
      )

      try {
        expect(await call('openai').send('organize a tarefa')).toEqual({ id: '', closed: true })
        expect(await agentMessages().countDocuments({ sessionId: BOT })).toBe(0)
        expect(await listPendingUserMessages(OWNER, BOT)).toEqual([])
        await expect(
          settleVoiceTurn(
            { sessionId: BOT, userId: OWNER, typedByOwner: false, engine: 'claude-code' },
            [{ metadata: { voice: MARK } }],
          ),
        ).rejects.toMatchObject({ code: 'voice_engine_closed' })
        expect(await held(BOT)).toBe(0)
        await expect(
          settleVoiceTurn(
            { sessionId: BOT, userId: OWNER, typedByOwner: true, engine: 'claude-code' },
            [],
          ),
        ).resolves.toBe(false)
      } finally {
        config.mexericaVoice.berga = was
        await agentConversations().updateOne(
          { sessionId: BOT },
          { $unset: { 'metadata.source': '' } },
        )
      }
    })

    test('with its switch on the Berga takes the request just said, alone, and nothing else from a call', async () => {
      const was = config.mexericaVoice.berga
      const said = { metadata: { voice: MARK } }
      const settle = (
        change: Partial<Parameters<typeof settleVoiceTurn>[0]> = {},
        inputs: { metadata?: unknown }[] = [said],
        sessionId = BOT,
      ) =>
        settleVoiceTurn(
          { sessionId, userId: OWNER, typedByOwner: false, engine: 'claude-code', ...change },
          inputs,
        )
      const refused = { code: 'voice_engine_closed' }
      const STEP = new ObjectId().toHexString()

      runtime()
      await agentConversations().updateOne(
        { sessionId: BOT },
        { $set: { 'metadata.source': 'agent.berga' } },
      )
      config.mexericaVoice.berga = true
      try {
        // Said in the call and sent at once: the turn runs, held as any voice turn.
        const sent = await call('openai').send('quem está trabalhando?')

        await sent?.done
        expect(sent?.closed).toBeUndefined()
        expect(during.at(-1)).toMatchObject({ here: false })
        expect(
          await agentConversations().countDocuments({
            sessionId: BOT,
            voiceTurn: { proven: true },
          }),
        ).toBe(1)
        // Its turn runs in a session of its own, with the Berga's instructions for a call.
        const spoken: UIMessage = {
          id: 'berga-spoken',
          role: 'user',
          metadata: { voice: MARK },
          parts: [{ type: 'text', text: 'quem está trabalhando?' }],
        }

        const earlier: UIMessage = {
          id: 'berga-earlier',
          role: 'assistant',
          parts: [{ type: 'text', text: 'SECRET earlier answer' }],
        }
        const heard = (await turn([earlier, spoken])).voice

        expect(heard).toMatchObject({
          instructions: BERGA_CALL_INSTRUCTIONS,
          prompt: { text: expect.stringContaining('quem está trabalhando?') },
        })
        // Nothing of the chat's history goes with it: only what was just said.
        expect(heard?.prompt.history).toBe('')
        expect(JSON.stringify(heard)).not.toContain('SECRET')
        // A card that waits in the Berga's chat is never offered to a call: the app answers it.
        expect(await voiceCard(BOT, 'any-wait')).toBeUndefined()
        // While the Berga is busy, here or on another replica, the request is not sent and never
        // enters the queue: the conversation is claimed without it, and nothing is stored.
        let enqueued = 0
        const stored = await agentMessages().countDocuments({ sessionId: BOT })

        installTurnRunner({
          claimAgentRunForSession: async () => null,
          hasActiveAgentRunForSession: async () => true,
          claimAgentRunOrEnqueue: async () => {
            enqueued += 1

            return { mode: 'queued' }
          },
        })
        expect(await call('openai').send('e o que parou?')).toEqual({ id: '', closed: true })
        expect(enqueued).toBe(0)
        expect(await listPendingUserMessages(OWNER, BOT)).toEqual([])
        expect(await agentMessages().countDocuments({ sessionId: BOT })).toBe(stored)
        runtime()
        // One that did wait in a queue, however it got there, is stopped as it is prepared.
        await expect(settle({ queued: true })).rejects.toMatchObject(refused)
        // A resumed turn, one that carries another input, and what nobody typed while it is held.
        await expect(settle({ resumed: true })).rejects.toMatchObject(refused)
        await expect(settle({}, [said, said])).rejects.toMatchObject(refused)
        await expect(settle({}, [said, {}])).rejects.toMatchObject(refused)
        await expect(settle({}, [])).rejects.toMatchObject(refused)
        // An engine outside the list, as for any Bot.
        await expect(settle({ engine: 'codex' })).rejects.toMatchObject(refused)
        // A step under the Berga never takes anything from a call.
        await agentConversations().insertOne({
          sessionId: STEP,
          ...scope,
          title: 'Step',
          parentSessionId: BOT,
          agentRuntime: 'claude-code',
          firstMessage: '',
          messageCount: 0,
          createdAt: new Date(),
          lastActiveAt: new Date(),
        } as never)
        await expect(settle({}, [said], STEP)).rejects.toMatchObject(refused)
        // What the owner types alone runs, and lifts the mark.
        await agentMessages().deleteMany({ sessionId: BOT })
        await expect(settle({ typedByOwner: true }, [])).resolves.toBe(false)
        // The switch off again: closed as before, whatever was said.
        config.mexericaVoice.berga = false
        expect(await call('openai').send('quem está trabalhando?')).toEqual({
          id: '',
          closed: true,
        })
        await expect(settle()).rejects.toMatchObject(refused)
      } finally {
        config.mexericaVoice.berga = was
        await agentConversations().updateOne(
          { sessionId: BOT },
          { $unset: { 'metadata.source': '' } },
        )
        await agentConversations().deleteOne({ sessionId: STEP })
        await agentMessages().deleteMany({ sessionId: STEP })
      }
    }, 20_000)

    test('a request that waited from before, work handed to a conversation on another engine and a held conversation’s own turns do not run on an engine outside the list', async () => {
      runtime()
      // It was queued while the engine was on the list, and is not when its turn is prepared.
      const busy = createAgentRun(OWNER, BOT, 'stream-busy')

      agentRuns.set(busy.key, busy)
      const sent = await call('google').send('apaga os arquivos')

      agentRuns.delete(busy.key)
      expect(sent?.queued).toBe(true)
      open = []
      try {
        await expect(startQueuedTurn(OWNER, BOT)).rejects.toMatchObject({
          code: 'voice_engine_closed',
        })
        expect(during).toEqual([])
        expect(await held(BOT)).toBe(0)
        expect(await getSessionBypass(BOT, OWNER)).toBe(true)
      } finally {
        open = ['claude-code']
        await clearPendingUserMessages(OWNER, BOT)
      }
      // The list has this Bot's engine, and the turn really runs on another one.
      await expect(
        turn([{ ...(await typedMessage('said-elsewhere')), metadata: { voice: MARK } }], false, {
          endpoint: { url: 'wss://runtime.invalid/acp', authKey: 'k', provider: 'codex' },
        } as never),
      ).rejects.toMatchObject({ code: 'voice_engine_closed' })
      expect(await held(BOT)).toBe(0)
      // A conversation that is held: a turn nobody typed does not run there on such an engine,
      await agentConversations().updateOne({ sessionId: BOT }, { $set: { voiceBorn: true } })
      await expect(
        turn([await typedMessage('report-elsewhere')], false, {
          origin: 'trigger',
          endpoint: { url: 'wss://runtime.invalid/acp', authKey: 'k', provider: 'codex' },
        } as never),
      ).rejects.toMatchObject({ code: 'voice_engine_closed' })
      // (The refused turns above never ended their runs in this helper.)
      agentRuns.clear()
      // while what its owner types does, and a conversation that is not held is not touched.
      await turn([await typedMessage('typed-elsewhere')], true, {
        endpoint: { url: 'wss://runtime.invalid/acp', authKey: 'k', provider: 'codex' },
      } as never)
      await turn([await typedMessage('trigger-elsewhere')], false, {
        origin: 'trigger',
        endpoint: { url: 'wss://runtime.invalid/acp', authKey: 'k', provider: 'codex' },
      } as never)
      expect(during.at(-1)).toMatchObject({ here: true })
    }, 20_000)

    test('what was refused is closed: stored before its turn, it is never an input of the next request the owner types, from the queue, from a delivery or after a resume', async () => {
      const codex = {
        endpoint: { url: 'wss://runtime.invalid/acp', authKey: 'k', provider: 'codex' },
      }
      // As the server does: the input is stored first, then its turn is prepared.
      const asServer = (extra: object) =>
        installTurnRunner({
          claimAgentRunForSession: async () => () => {},
          hasActiveAgentRunForSession: async () => false,
          runAgentForTrigger: async ({ messages }) => {
            await stored(messages)
            await turn(messages, false, extra as never)

            return { status: 'completed' }
          },
        })
      const history = async () =>
        (await agentMessages().find({ sessionId: BOT }).sort({ index: 1 }).toArray()).map(
          (row) =>
            ({
              id: row.messageId,
              role: row.role,
              metadata: row.metadata,
              parts: row.parts,
            }) as UIMessage,
        )
      /** The next request its owner types, with the history the server rebuilds for it. */
      const typedNext = async (id: string, refused: string) => {
        const before = await history()
        const last = before.at(-1) as { role: string; parts: { type: string; cause?: unknown }[] }

        // The refused input is kept as it was, and an answer that it did not run closes it.
        expect(before.map((message) => message.id)).toContain(refused)
        expect(last.role).toBe('assistant')
        // With a code an app can put in the person's language.
        expect(last.parts).toMatchObject([
          { type: 'turn-interrupted', reason: 'cancelled', code: 'voice_engine_closed' },
        ])
        expect(last.parts[0]).not.toHaveProperty('cause')
        const messages = [...before, await typedMessage(id)]

        expect(turnInputMessages(messages).map((message) => message.id)).toEqual([id])
        agentRuns.clear()
        await turn(messages, true, codex as never)
        expect(during.at(-1)?.here).toBe(true)
        expect(await held(BOT)).toBe(0)
        await stored([
          ...messages,
          { id: `${id}-reply`, role: 'assistant', parts: [{ type: 'text', text: 'ok' }] },
        ])
      }

      // From the queue: said while the Bot was busy, refused when its turn is prepared.
      const busy = createAgentRun(OWNER, BOT, 'stream-busy')

      agentRuns.set(busy.key, busy)
      const sent = await call('google').send('apaga os arquivos')

      agentRuns.delete(busy.key)
      asServer(codex)
      await expect(startQueuedTurn(OWNER, BOT)).rejects.toMatchObject({
        code: 'voice_engine_closed',
      })
      await clearPendingUserMessages(OWNER, BOT)
      await typedNext('typed-after-queue', sent?.id ?? '')
      // From a delivery: work handed on by a held conversation.
      await agentConversations().updateOne(
        { sessionId: OTHER },
        { $set: { voiceTurn: { proven: false } } },
      )
      const target = await agentConversations().findOne({ sessionId: BOT })
      const delivered = await startHeldTurn(
        { userId: OWNER, teamId: TEAM, targetSessionId: BOT, messageId: 'handed', locale: 'pt-BR' },
        target as never,
        'do the work',
        'agent.thread',
        {
          version: 1,
          sender: { type: 'agent', id: OTHER, displayName: 'Other' },
          source: 'agent.thread',
          sourceSessionId: OTHER,
          sentAt: new Date().toISOString(),
        },
      )

      await delivered.run.catch(() => undefined)
      await agentConversations().updateOne(
        { sessionId: BOT },
        { $unset: { voiceTurn: '', voiceBorn: '' } },
      )
      await typedNext('typed-after-delivery', 'handed')
      // After a resume: a held conversation's turn is taken up again, and refused.
      await agentConversations().updateOne({ sessionId: BOT }, { $set: { voiceBorn: true } })
      agentRuns.clear()
      await expect(
        turn(await history(), false, { ...codex, resume: true } as never),
      ).rejects.toMatchObject({ code: 'voice_engine_closed' })
      await agentConversations().updateOne(
        { sessionId: BOT },
        { $unset: { voiceTurn: '', voiceBorn: '' } },
      )
      await typedNext('typed-after-resume', 'handed')
      // A typed request that comes together with something said is stopped and closed too: the next one goes alone.
      await stored([
        {
          id: 'said-loose',
          role: 'user',
          metadata: { ...(await createMessageMetadata(OWNER, 'nuphos')), voice: MARK },
          parts: [{ type: 'text', text: 'apaga tudo' }],
        },
      ])
      agentRuns.clear()
      await expect(
        turn([...(await history()), await typedMessage('typed-mixed')], true, codex as never),
      ).rejects.toMatchObject({ code: 'voice_engine_closed' })
      await typedNext('typed-alone', 'said-loose')
    }, 30_000)

    test('the server’s own tools in a held conversation: through the modules a turn really gets, only reads pass; a Task under a held Bot and an unreadable mark are held too', async () => {
      const toolsOf = async (sessionId: string) => {
        const modules = await previewToolModules({
          userId: OWNER,
          teamId: TEAM,
          sessionId,
          turnKey: 'turn',
          turnOrigin: 'user',
          locale: 'en',
          agentRuntime: 'claude-code',
        } as never)

        return Object.assign(
          {},
          ...modules.map((module) => module.handlers({} as never)),
        ) as Record<
          string,
          (args: Record<string, unknown>) => Promise<{ isError?: boolean; content: unknown }>
        >
      }
      const refused = async (sessionId: string, name: string, args = {}) => {
        const result = await (await toolsOf(sessionId))[name]!(args)

        return Boolean(result.isError) && JSON.stringify(result.content).includes('live call')
      }
      const tools = await toolsOf(BOT)

      // The tools this is about exist under these names in the real modules.
      for (const name of ['create_thread', 'create_bot', 'list_tasks'])
        expect(Object.keys(tools)).toContain(name)
      // Not held: nothing is refused by this guard.
      expect(await refused(BOT, 'list_tasks')).toBe(false)
      expect(await refused(BOT, 'create_thread', {})).toBe(false)
      // Held: what acts is refused before it runs, what reads is not.
      await say()
      const before = await agentConversations().countDocuments({ teamId: TEAM })

      expect(await refused(BOT, 'create_thread', { title: 'x', prompt: 'do it' })).toBe(true)
      expect(await refused(BOT, 'create_bot', { name: 'x' })).toBe(true)
      expect(await refused(BOT, 'list_tasks')).toBe(false)
      expect(await agentConversations().countDocuments({ teamId: TEAM })).toBe(before)
      // Every tool the real modules bring that is not on the read list is refused, whoever added it.
      const all = await toolsOf(BOT)
      const acting = Object.keys(all).filter((name) => !Object.hasOwn(AFTER_READ, name))

      expect(acting.length).toBeGreaterThan(20)
      for (const name of acting) {
        const result = await all[name]!({})

        expect([
          name,
          Boolean(result.isError),
          JSON.stringify(result.content).includes('live call'),
        ]).toEqual([name, true, true])
      }
      // The reply in the owner's private chat: only the 1:1 with this Bot, never a chat started as a group.
      const chat = (sessionId: string, group: boolean) =>
        agentConversations().insertOne({
          sessionId,
          ...scope,
          kind: 'channel',
          ...(group ? { group: true } : {}),
          agentSessionIds: [BOT],
          generalAccess: 'none',
          title: '',
          firstMessage: '',
          messageCount: 0,
          createdAt: new Date(),
          lastActiveAt: new Date(),
        } as never)
      const [alone, direct] = [new ObjectId().toHexString(), new ObjectId().toHexString()]

      await chat(alone, true)
      // A group with only the owner and the Bot in it, and no other chat between them.
      expect(await refused(BOT, 'channel_post', { channelId: alone, text: 'oi' })).toBe(true)
      await agentConversations().deleteOne({ sessionId: alone })
      await chat(direct, false)
      expect(await refused(BOT, 'channel_post', { channelId: direct, text: 'oi' })).toBe(false)
      expect(await refused(BOT, 'channel_post', { channelId: alone, text: 'oi' })).toBe(true)
      await agentConversations().deleteOne({ sessionId: direct })
      // The same after a read through Mexerica Plugins, with no call involved: only the 1:1 is private.
      const posts: string[] = []
      const [group, single] = [new ObjectId().toHexString(), new ObjectId().toHexString()]
      const linearKey = config.byos.linear.encryptionKey

      config.byos.linear.encryptionKey = 'aa'.repeat(32)
      // No plugin runs without its key, so the guard is made with one.
      const [afterRead] = guardProjectReads(
        [
          {
            definitions: [],
            handlers: () => ({
              channel_post: (args: Record<string, unknown>) => {
                posts.push(String(args.channelId))

                return Promise.resolve({ content: [] })
              },
            }),
          } as never,
        ],
        { sessionId: OTHER, userId: OWNER, teamId: TEAM, turnKey: 'turn' } as never,
        { readInTurn: async () => true, sessionReadAt: async () => undefined },
      )
      const post = afterRead!.handlers({} as never).channel_post!

      try {
        for (const [sessionId, isGroup] of [
          [group, true],
          [single, false],
        ] as const) {
          await agentConversations().insertOne({
            sessionId,
            ...scope,
            kind: 'channel',
            ...(isGroup ? { group: true } : {}),
            agentSessionIds: [OTHER],
            generalAccess: 'none',
            title: '',
            firstMessage: '',
            messageCount: 0,
            createdAt: new Date(),
            lastActiveAt: new Date(),
          } as never)
          expect(Boolean((await post({ channelId: sessionId })).isError)).toBe(isGroup)
          await agentConversations().deleteOne({ sessionId })
        }
      } finally {
        config.byos.linear.encryptionKey = linearKey
      }
      expect(posts).toEqual([single])
      // A conversation that is gone by the time its tool is called is not "one with no mark".
      const gone = new ObjectId().toHexString()

      await agentConversations().insertOne({
        sessionId: gone,
        ...scope,
        title: 'Gone',
        avatar: 'bot',
        agentRuntime: 'claude-code',
        firstMessage: '',
        messageCount: 0,
        createdAt: new Date(),
        lastActiveAt: new Date(),
      } as never)
      const late = await toolsOf(gone)

      expect(JSON.stringify((await late.create_thread!({})).content)).not.toContain('live call')
      await agentConversations().deleteOne({ sessionId: gone })
      const result = await late.create_thread!({ title: 'x', prompt: 'do it' })

      expect(result.isError).toBe(true)
      expect(JSON.stringify(result.content)).toContain('live call')
      // A Task under the held Bot, with no mark of its own.
      const task = new ObjectId().toHexString()

      await newTask(task)
      await agentConversations().updateOne({ sessionId: task }, { $unset: { voiceBorn: '' } })
      expect(await refused(task, 'create_thread', { title: 'x', prompt: 'do it' })).toBe(true)
      await agentConversations().deleteOne({ sessionId: task })
      // Its owner types: the tools are back.
      await typeIn(BOT)
      expect(await refused(BOT, 'create_thread', {})).toBe(false)
      // The mark cannot be read: what acts is refused.
      const restore = markUnreadable()

      try {
        expect(await refused(BOT, 'create_thread', { title: 'x', prompt: 'do it' })).toBe(true)
      } finally {
        restore()
      }
    }, 30_000)

    test('a card in a held conversation has no standing answer: once or refuse, with the real mark and the real switch', async () => {
      const offered = [
        { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
        { optionId: 'allow-always', name: 'Always allow', kind: 'allow_always' },
        { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
      ]
      /** A native call asking for permission, answered in the app with `chosen`. */
      const asks = async (chosen?: string) => {
        const frames: Record<string, unknown>[] = []
        let asked = false
        const outcome = await permissionAfterPluginRead(
          {
            userId: OWNER,
            conversationId: BOT,
            request: {
              sessionId: 's',
              toolCall: { toolCallId: 'call', title: 'Bash', rawInput: { command: 'rm -rf x' } },
              options: offered,
            },
            emit: (frame) => frames.push(frame),
            handleTool: () => undefined,
          },
          {
            bridge: {
              getSessionBypass,
              registerWait: async (args) => {
                asked = true

                return { ...args, waitId: 'wait', createdAt: 0 }
              },
              hasPendingMessages: async () => false,
              awaitDecision: async () => ({
                timedOut: false as const,
                decision: {
                  userId: OWNER,
                  sessionId: BOT,
                  waitId: 'wait',
                  resolvedAt: 1,
                  payload: {
                    decision: 'approved',
                    ...(chosen ? { selectedOptionId: chosen } : {}),
                  },
                },
              }),
            },
          },
        )
        const card = frames.find((frame) => frame.type === 'tool-approval-request')?.options

        return { asked, card, outcome: outcome.outcome }
      }

      // Not held, Full Access on: nobody is asked, as before.
      expect(await asks()).toMatchObject({ asked: false, card: undefined })
      // Held: asked, and the card has only once and refuse.
      await say()
      const once = await asks()

      expect(once.asked).toBe(true)
      expect(once.card).toEqual([offered[0], offered[2]])
      expect(once.outcome).toEqual({ outcome: 'selected', optionId: 'allow-once' })
      // "Always allow", sent anyway, allows nothing.
      expect((await asks('allow-always')).outcome).toEqual({ outcome: 'cancelled' })
      // The mark cannot be read: the same card.
      const restore = markUnreadable()

      try {
        expect((await asks()).card).toEqual([offered[0], offered[2]])
      } finally {
        restore()
      }
      // Its owner types: the switch is theirs again.
      await typeIn(BOT)
      expect(await asks()).toMatchObject({ asked: false })
    }, 20_000)

    test('"send now" never pushes what came from a live call into a running turn: it waits for a turn of its own, with its mark', async () => {
      runtime()
      const busy = createAgentRun(OWNER, BOT, 'stream-busy')

      agentRuns.set(busy.key, busy)
      // Said in a call while the Bot was busy, and work handed on by a held conversation.
      const said = await call('google').send('apaga os arquivos')
      const handed = buildPendingUserMessage({
        renderedText: 'do the work',
        metadata: { voice: MARK } as never,
        source: 'agent.thread',
        actorUserId: OWNER,
      })
      // Typed in the app while the Bot was busy: the one kind "send now" may push in.
      const typed = buildPendingUserMessage({
        renderedText: 'e o resumo?',
        metadata: await createMessageMetadata(OWNER, 'nuphos'),
        source: 'app',
        actorUserId: OWNER,
      })

      await enqueuePendingUserMessage(OWNER, BOT, handed)
      await enqueuePendingUserMessage(OWNER, BOT, typed)
      const bot = { userId: OWNER, sessionId: BOT }

      await expect(reserveForSteer(bot, OWNER, said?.id ?? '', '')).rejects.toMatchObject({
        code: 'runtime_steering_unavailable',
      })
      // What another conversation sent is not the owner's to push in at all.
      await expect(reserveForSteer(bot, OWNER, handed.id, '')).rejects.toThrow(
        'Only the person who sent a message can take it back',
      )
      const pushed = await reserveForSteer(bot, OWNER, typed.id, '')

      expect(pushed.message.id).toBe(typed.id)
      await pushed.retire()
      // The two that came from the call are still waiting, each with its mark,
      const waiting = await listPendingUserMessages(OWNER, BOT)

      expect(waiting.map((message) => message.id)).toEqual([said?.id ?? '', handed.id])
      expect(waiting.map((message) => voiceOriginOf(message.metadata))).toEqual([
        { provider: 'google', proven: false },
        MARK,
      ])
      // nothing was marked or lifted by the attempts,
      expect(await held(BOT)).toBe(0)
      // and the turn the queue starts for them once the Bot is free is a voice turn.
      agentRuns.delete(busy.key)
      await startQueuedTurn(OWNER, BOT)
      expect(during.at(-1)?.here).toBe(false)
      expect(during.at(-1)?.inputs).toContain(said?.id ?? '')
    }, 20_000)

    test('text typed into a running voice turn lifts nothing: the conversation stays held until its owner’s next request is prepared alone', async () => {
      await say()
      expect(await getSessionBypass(BOT, OWNER)).toBe(false)
      // What the steer route does to the conversation for text typed now in the signed-in app:
      // it keeps the stamp of the owner's request, and so writes nothing.
      const signedIn = { get: (key: string) => (key === 'sessionId' ? 'app-session' : undefined) }

      expect(keepsOwnerRequest(signedIn, null)).toBe(true)
      // And for text from anywhere else: the stamp goes, the mark stays.
      await insertedUnsigned(BOT)
      expect(await getSessionBypass(BOT, OWNER)).toBe(false)
      expect(
        await agentConversations().countDocuments({
          sessionId: BOT,
          voiceTurn: { $exists: true },
        } as never),
      ).toBe(1)
      // Only a request typed by its owner, prepared as a turn with nothing else running, lifts it.
      await typeIn(BOT)
      expect(await getSessionBypass(BOT, OWNER)).toBe(true)
    }, 20_000)
    test('a resume goes on with the last inputs: one said in a call or handed on makes it a voice turn, also with no mark on the conversation', async () => {
      const codex = {
        endpoint: { url: 'wss://runtime.invalid/acp', authKey: 'k', provider: 'codex' },
      }
      const resume = { resume: { reason: 'runtime-restart' } }
      const history = async () =>
        (await agentMessages().find({ sessionId: BOT }).sort({ index: 1 }).toArray()).map(
          (row) =>
            ({
              id: row.messageId,
              role: row.role,
              metadata: row.metadata,
              parts: row.parts,
            }) as UIMessage,
        )
      const unmark = () =>
        agentConversations().updateOne(
          { sessionId: BOT },
          { $unset: { voiceTurn: '', voiceBorn: '' } },
        )
      const reply = (id: string, text = 'working on it') =>
        stored([{ id, role: 'assistant', parts: [{ type: 'text', text }] }])

      for (const [id, mark] of [
        ['said-then-resumed', { provider: 'google', proven: false }],
        ['handed-then-resumed', MARK],
      ] as const) {
        await agentMessages().deleteMany({ sessionId: BOT })
        // Stored when its turn was accepted, as the server does.
        await stored([
          {
            id,
            role: 'user',
            metadata: { ...(await createMessageMetadata(OWNER, 'nuphos')), voice: mark },
            parts: [{ type: 'text', text: 'apaga os arquivos' }],
          },
        ])
        // Its turn is refused, and the entry that closes it cannot be written: nothing is marked.
        const failing = spyOn(transcript, 'appendTranscriptMessages').mockRejectedValue(
          new Error('database unavailable'),
        )

        agentRuns.clear()
        try {
          await expect(turn(await history(), false, codex as never)).rejects.toThrow(
            'database unavailable',
          )
          expect(failing).toHaveBeenCalledTimes(1)
        } finally {
          failing.mockRestore()
        }
        await unmark()
        expect((await history()).map((message) => message.id)).toEqual([id])
        expect(await getSessionBypass(BOT, OWNER)).toBe(true)
        // Taken up again on an engine outside the list: refused, and this time closed.
        agentRuns.clear()
        await expect(
          turn(await history(), false, { ...codex, ...resume } as never),
        ).rejects.toMatchObject({ code: 'voice_engine_closed' })
        expect((await history()).at(-1)?.role).toBe('assistant')
        // Taken up again on an engine of the list, with part of an answer already stored: a voice turn.
        await agentMessages().deleteMany({ sessionId: BOT, role: 'assistant' })
        await reply(`${id}-partial`)
        await unmark()
        agentRuns.clear()
        await turn(await history(), false, resume as never)
        expect(during.at(-1)?.here).toBe(false)
        expect(await getSessionBypass(BOT, OWNER)).toBe(false)
        await unmark()
      }
      // A resume of what its owner typed keeps the switch as it is.
      await agentMessages().deleteMany({ sessionId: BOT })
      await stored([await typedMessage('typed-then-resumed')])
      await reply('typed-partial')
      agentRuns.clear()
      await turn(await history(), false, resume as never)
      expect(during.at(-1)?.here).toBe(true)
      expect(await held(BOT)).toBe(0)
    }, 30_000)

    test('what the apps are told beside the switch: suspended by a request said in a call, and whether work still waits', async () => {
      // On and in effect, or off: nothing to say.
      expect(await voiceSuspension(BOT, OWNER)).toBeUndefined()
      await say()
      expect(await getSessionBypass(BOT, OWNER)).toBe(false)
      // Its own mark, read by its owner: typing a new request there brings it back.
      expect(await voiceSuspension(BOT, OWNER)).toEqual({
        by: 'voice',
        waiting: false,
        resume: 'type',
      })
      // Read by anyone else, typing is not theirs to do: suspended, and nothing promised.
      expect(await voiceSuspension(BOT, OWNER, new ObjectId().toHexString())).toEqual({
        by: 'voice',
        waiting: false,
      })
      // A Task under it, with no mark of its own: typing in the Task does not lift the mark above.
      const under = new ObjectId().toHexString()
      const own = new ObjectId().toHexString()
      const step = new ObjectId().toHexString()

      await newTask(under)
      await agentConversations().updateOne({ sessionId: under }, { $unset: { voiceBorn: '' } })
      expect(await voiceSuspension(under, OWNER)).toEqual({ by: 'voice', waiting: false })
      // Work from the call waits in the queue: typing now would not lift it yet.
      const waiting = buildPendingUserMessage({
        renderedText: 'do the work',
        metadata: { voice: MARK } as never,
        source: 'agent.thread',
        actorUserId: OWNER,
      })

      await enqueuePendingUserMessage(OWNER, BOT, waiting)
      expect(await voiceSuspension(BOT, OWNER)).toEqual({
        by: 'voice',
        waiting: true,
        resume: 'type',
      })
      await clearPendingUserMessages(OWNER, BOT)
      // Its owner types in the Bot: the Bot is free, and the Tasks below keep only their own marks.
      await typeIn(BOT)
      expect(await voiceSuspension(under, OWNER)).toBeUndefined()
      // A Task with a mark of its own under a Bot that is free: typing in the Task brings it back.
      await newTask(own)
      await agentConversations().updateOne({ sessionId: own }, { $set: { voiceBorn: true } })
      expect(await voiceSuspension(own, OWNER)).toEqual({
        by: 'voice',
        waiting: false,
        resume: 'type',
      })
      // A Berga step never runs in Full Access, held or not: nothing to bring back by typing.
      await newTask(step)
      await agentConversations().updateOne({ sessionId: step }, {
        $set: {
          voiceBorn: true,
          delegation: {
            requestId: `berga:${'a'.repeat(16)}:${'b'.repeat(24)}:0`,
            promptHash: 'h',
            ready: true,
          },
        },
      } as never)
      expect(await voiceSuspension(step, OWNER)).toEqual({ by: 'voice', waiting: false })
      await agentConversations().deleteMany({ sessionId: { $in: [under, own, step] } })
      await say()
      // The switch is off: held or not, there is nothing to resume.
      await setSessionBypass(BOT, OWNER, false)
      expect(await voiceSuspension(BOT, OWNER)).toBeUndefined()
      await setSessionBypass(BOT, OWNER, true)
      // Its owner types: in effect again, and nothing to say.
      await typeIn(BOT)
      expect(await getSessionBypass(BOT, OWNER)).toBe(true)
      expect(await voiceSuspension(BOT, OWNER)).toBeUndefined()
      // The mark cannot be read: the answer is an error, never "not suspended".
      await say()
      const restore = markUnreadable()

      try {
        await expect(voiceSuspension(BOT, OWNER)).rejects.toThrow('database unavailable')
      } finally {
        restore()
      }
    }, 20_000)

    test('the owner typing while what was said is still being worked on does not lift it: only once nothing else runs', async () => {
      runtime()
      await (
        await call('google').send('apaga os arquivos')
      )?.done
      // The runtime goes on with that work by itself, on a run of its own.
      const background = createAgentRun(OWNER, BOT, 'stream-background', undefined, {
        runtimeOwned: true,
      })

      agentRuns.set(background.key, background)
      await turn([await typedMessage('typed-during')], true)
      expect(during.at(-1)).toMatchObject({ here: false, other: true })
      expect(await getSessionBypass(BOT, OWNER)).toBe(false)
      // That work is over: the owner's next typed request lifts it.
      agentRuns.delete(background.key)
      await turn([await typedMessage('typed-after')], true)
      expect(during.at(-1)).toMatchObject({ here: true })
    }, 20_000)
  },
)
