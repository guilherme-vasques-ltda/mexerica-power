// A request said in a call while the Bot is busy waits in the conversation's real queue. The
// queue then starts its own turn for it, and the call must find that turn's answer by the id the
// message was sent with: the id the turn receives and the conversation stores. Only the runtime
// is a double. Against a real MongoDB; runs when TEST_MONGODB_URI is set, with MONGODB_URI
// pointing at the same server.
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { setupAgentIndexes } from '@/lib/agent/db/events'
import { useVoiceEngineList } from '@/lib/test/doubles/voice-engine-list'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { appendTranscriptMessages } from '@/lib/agent/db/transcript'
import * as attribution from '@/lib/agent/message-attribution'
import { clearPendingUserMessages, hasPendingUserMessage } from '@/lib/agent/pending-messages'
import { startQueuedTurn } from '@/lib/agent/queued-turn'
import { takeTurnQueue } from '@/lib/agent/pending-queue'
import { agentRuns } from '@/lib/agent/run-admission'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import { closeDb, connectDb } from '@/lib/db'
import { carriedUserMessages } from '@/routes/agent/chat-preview-prepare'

import { conversationBridge } from './chat'

const SESSION = new ObjectId().toHexString()
const OWNER = new ObjectId().toHexString()
const TEAM = new ObjectId().toHexString()
const TEAMMATE = new ObjectId().toHexString()

type Run = typeof agentRuns extends Map<string, infer R> ? R : never

const running = (streamId: string, actor = OWNER) => {
  agentRuns.set(streamId, {
    trace: { userId: actor },
    userId: OWNER,
    sessionId: SESSION,
    streamId,
    createdAt: Date.now(),
    done: false,
  } as unknown as Run)

  return () => agentRuns.delete(streamId)
}
const store = (messages: { id: string; role: string; parts: unknown[] }[]) =>
  appendTranscriptMessages({
    sessionId: SESSION,
    userId: OWNER,
    teamId: TEAM,
    title: '',
    firstMessage: 'Order notes',
    messages: messages as never,
    preserveTitle: true,
  })
const says = (id: string, text: string) => ({
  id,
  role: 'assistant',
  parts: [{ type: 'text', text }],
})

// These suites are about a turn a call starts: the engine here is one a voice turn may run on.
useVoiceEngineList({ provenVoiceEngines: () => ['claude-code'] })

describe.skipIf(!process.env.TEST_MONGODB_URI)('a request said while the Bot is busy', () => {
  /** The user messages of each turn the queue started, by the ids the turn was given. */
  const turns: string[][] = []
  const spies: { mockRestore: () => void }[] = []

  beforeAll(async () => {
    await connectDb()
    await setupAgentIndexes()
    await agentConversations().insertOne({
      sessionId: SESSION,
      userId: OWNER,
      teamId: TEAM,
      title: 'Order notes',
      firstMessage: 'Order notes',
      agentRuntime: 'claude-code',
      createdAt: new Date(),
      lastActiveAt: new Date(),
    } as never)
    spies.push(spyOn(attribution, 'createMessageMetadata').mockResolvedValue({} as never))
  })
  afterEach(async () => {
    resetTurnRunner()
    agentRuns.clear()
    turns.length = 0
    await clearPendingUserMessages(OWNER, SESSION)
    await agentMessages().deleteMany({ sessionId: SESSION })
  })
  afterAll(async () => {
    for (const spy of spies) spy.mockRestore()
    await agentConversations().deleteMany({ sessionId: SESSION })
    await closeDb()
  })

  test('its answer is the one of the turn the queue started for it, found by the id it was sent with', async () => {
    const busyOver = running('run-busy')

    await store([
      { id: 'typed-1', role: 'user', parts: [{ type: 'text', text: 'Summarize the order.' }] },
    ])
    installTurnRunner({
      runAgentForTrigger: async ({ messages }) => {
        const over = running('run-queued')

        // As the real runner does, the turn stores its input before the runtime answers.
        await store(messages)
        turns.push(messages.filter((message) => message.role === 'user').map((m) => m.id))
        await Bun.sleep(700)
        await store([says('run-queued', 'The order code is PX-4471.')])
        over()

        return { status: 'completed' }
      },
    })
    const bridge = conversationBridge({ userId: OWNER, sessionId: SESSION, teamId: TEAM })
    const sent = await bridge.send('what is the order code?')

    expect(sent?.queued).toBe(true)
    expect(await hasPendingUserMessage(OWNER, SESSION, sent?.id ?? '')).toBe(true)
    await Bun.sleep(700)
    expect(turns).toEqual([])
    // The busy turn ends with its own answer, which is not this request's.
    await store([says('run-busy', 'ANSWER OF THE BUSY TURN')])
    busyOver()
    await startQueuedTurn(OWNER, SESSION)
    const runId = await sent?.done

    expect(runId).toBe('run-queued')
    expect(turns.at(-1)).toContain(sent?.id ?? '')
    expect(
      await agentMessages().countDocuments({
        sessionId: SESSION,
        messageId: sent?.id,
        role: 'user',
      }),
    ).toBe(1)
    expect(await bridge.reply(runId ?? '')).toBe('The order code is PX-4471.')
    expect(await hasPendingUserMessage(OWNER, SESSION, sent?.id ?? '')).toBe(false)
    expect(turns).toHaveLength(1)
  }, 30_000)

  test('folded into the next turn the person starts, its answer is that turn’s, by the same id', async () => {
    const busyOver = running('run-busy')
    const bridge = conversationBridge({ userId: OWNER, sessionId: SESSION, teamId: TEAM })
    const sent = await bridge.send('what is the order code?')

    expect(sent?.queued).toBe(true)
    await store([says('run-busy', 'ANSWER OF THE BUSY TURN')])
    busyOver()
    // The person types in the app: that turn takes what they left in the queue, as the chat does.
    const over = running('run-typed')
    const carried = carriedUserMessages(await takeTurnQueue(OWNER, SESSION, OWNER))

    expect(carried.map((message) => message.id)).toEqual([sent?.id ?? ''])
    await store([
      ...carried,
      { id: 'typed-2', role: 'user', parts: [{ type: 'text', text: 'And who ordered it?' }] },
    ])
    await Bun.sleep(700)
    await store([says('run-typed', 'The code is PX-4471, ordered by the test account.')])
    over()
    const runId = await sent?.done

    expect(runId).toBe('run-typed')
    expect(await bridge.reply(runId ?? '')).toBe(
      'The code is PX-4471, ordered by the test account.',
    )
  }, 30_000)

  test('two requests the same turn took hear its answer once', async () => {
    const busyOver = running('run-busy')
    const bridge = conversationBridge({ userId: OWNER, sessionId: SESSION, teamId: TEAM })
    const first = await bridge.send('what is the order code?')
    const second = await bridge.send('and who ordered it?')

    busyOver()
    const over = running('run-typed')
    const carried = carriedUserMessages(await takeTurnQueue(OWNER, SESSION, OWNER))

    expect(carried.map((message) => message.id)).toEqual([first?.id ?? '', second?.id ?? ''])
    await store(carried)
    await Bun.sleep(700)
    await store([says('run-typed', 'PX-4471, ordered by the test account.')])
    over()
    const runs = [await first?.done, await second?.done]

    expect(runs.filter((runId) => runId === 'run-typed')).toHaveLength(1)
    expect(runs.filter((runId) => runId === null)).toHaveLength(1)
    expect(await bridge.reply('run-typed')).toBe('PX-4471, ordered by the test account.')
  }, 30_000)

  test("a teammate's turn that took the request is never read to the caller", async () => {
    const busyOver = running('run-busy', TEAMMATE)
    const bridge = conversationBridge({ userId: OWNER, sessionId: SESSION, teamId: TEAM })
    const sent = await bridge.send('what is the order code?')

    busyOver()
    const over = running('run-teammate', TEAMMATE)

    await store(carriedUserMessages(await takeTurnQueue(OWNER, SESSION, OWNER)))
    await Bun.sleep(700)
    await store([says('run-teammate', 'ANSWER TO THE TEAMMATE')])
    over()
    expect(await sent?.done).toBeNull()
  }, 30_000)

  test('the busy turn that was steered the request is never read: it answers what came before', async () => {
    const busyOver = running('run-busy')
    const bridge = conversationBridge({ userId: OWNER, sessionId: SESSION, teamId: TEAM })
    const sent = await bridge.send('what is the order code?')

    await store(carriedUserMessages(await takeTurnQueue(OWNER, SESSION, OWNER)))
    await Bun.sleep(700)
    await store([says('run-busy', 'ANSWER OF THE BUSY TURN')])
    busyOver()
    expect(await sent?.done).toBeNull()
  }, 30_000)

  test('an answer stored before the request is not its answer', async () => {
    const busyOver = running('run-busy')
    const bridge = conversationBridge({ userId: OWNER, sessionId: SESSION, teamId: TEAM })
    const sent = await bridge.send('what is the order code?')

    busyOver()
    const over = running('run-typed')
    const carried = carriedUserMessages(await takeTurnQueue(OWNER, SESSION, OWNER))

    await store([says('run-typed', 'ANSWER STORED BEFORE THE REQUEST')])
    await store(carried)
    await Bun.sleep(700)
    over()
    expect(await sent?.done).toBeNull()
  }, 30_000)

  test('a request taken off the queue without a turn has no answer: the busy one is never read', async () => {
    const busyOver = running('run-busy')
    const bridge = conversationBridge({ userId: OWNER, sessionId: SESSION, teamId: TEAM })
    const sent = await bridge.send('what is the order code?')

    expect(sent?.queued).toBe(true)
    await clearPendingUserMessages(OWNER, SESSION)
    await Bun.sleep(700)
    await store([says('run-busy', 'ANSWER OF THE BUSY TURN')])
    busyOver()
    expect(await sent?.done).toBeNull()
  }, 30_000)
})
