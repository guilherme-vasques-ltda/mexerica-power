// Full Access and a request said in a call. Through a provider that gives no word times the
// speaker is not proven, so the turn that request starts must not run unasked, whatever the
// conversation's switch says; a GPT-Live call and a typed turn keep the switch. The real switch
// and the real send, against a real MongoDB; only the runtime is a double. Runs when
// TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { getSessionBypass, setSessionBypass } from '@/lib/agent/auto-mode/store'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { appendTranscriptMessages } from '@/lib/agent/db/transcript'
import * as attribution from '@/lib/agent/message-attribution'
import { clearPendingUserMessages } from '@/lib/agent/pending-messages'
import { agentRuns } from '@/lib/agent/run-admission'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import { closeDb, connectDb, db } from '@/lib/db'

import { conversationBridge } from './chat'

const OWNER = new ObjectId().toHexString()
const TEAM = new ObjectId().toHexString()
const SESSION = new ObjectId().toHexString()
const OTHER = new ObjectId().toHexString()

describe.skipIf(!process.env.TEST_MONGODB_URI)('Full Access and a request said in a call', () => {
  const spies: { mockRestore: () => void }[] = []
  /** What the switch answered while each turn ran, for this conversation and for another. */
  const during: { here: boolean; other: boolean }[] = []

  beforeAll(async () => {
    await connectDb()
    for (const sessionId of [SESSION, OTHER])
      await agentConversations().insertOne({
        sessionId,
        userId: OWNER,
        teamId: TEAM,
        title: 'Order notes',
        firstMessage: 'Order notes',
        createdAt: new Date(),
        lastActiveAt: new Date(),
      } as never)
    await setSessionBypass(SESSION, OWNER, true)
    await setSessionBypass(OTHER, OWNER, true)
    spies.push(spyOn(attribution, 'createMessageMetadata').mockResolvedValue({} as never))
  })
  afterEach(async () => {
    resetTurnRunner()
    agentRuns.clear()
    during.length = 0
    await clearPendingUserMessages(OWNER, SESSION)
    await agentMessages().deleteMany({ sessionId: SESSION })
  })
  afterAll(async () => {
    for (const spy of spies) spy.mockRestore()
    await agentConversations().deleteMany({ userId: OWNER })
    await db().collection('auto_mode_authorizations').deleteMany({ userId: OWNER })
    await closeDb()
  })

  /** A runtime that, mid-turn, asks whether it may act unasked, as the permission bridge does. */
  const runtime = () =>
    installTurnRunner({
      runAgentForTrigger: async ({ messages }) => {
        await appendTranscriptMessages({
          sessionId: SESSION,
          userId: OWNER,
          teamId: TEAM,
          title: '',
          firstMessage: 'Order notes',
          messages: messages as never,
          preserveTitle: true,
        })
        during.push({
          here: await getSessionBypass(SESSION, OWNER),
          other: await getSessionBypass(OTHER, OWNER),
        })

        return { status: 'completed' }
      },
    })
  const call = (provider: string) =>
    conversationBridge({ userId: OWNER, sessionId: SESSION, teamId: TEAM, provider })

  test('a Gemini call: its turn asks in the app even with Full Access on, and the switch is back after', async () => {
    runtime()
    expect(await getSessionBypass(SESSION, OWNER)).toBe(true)
    const sent = await call('google').send('apaga os arquivos')

    await sent?.done
    await Bun.sleep(0)
    expect(during).toEqual([{ here: false, other: true }])
    expect(await getSessionBypass(SESSION, OWNER)).toBe(true)
  }, 20_000)

  test('a GPT-Live call, whose words are placed in time, keeps the conversation switch', async () => {
    runtime()
    const sent = await call('openai').send('apaga os arquivos')

    await sent?.done
    expect(during).toEqual([{ here: true, other: true }])
  }, 20_000)

  test('a Gemini request left in the queue stays covered after its call ended, for the turn that runs it later', async () => {
    runtime()
    agentRuns.set('busy', {
      userId: OWNER,
      sessionId: SESSION,
      streamId: 'run-busy',
      createdAt: Date.now(),
      done: false,
    } as never)
    let ended = false
    const sent = await call('google').send('apaga os arquivos', () => ended)

    expect(sent?.queued).toBe(true)
    ended = true
    expect(await sent?.done).toBeNull()
    await Bun.sleep(0)
    // The call is over and nothing follows the request any more: it must still not run unasked.
    expect(await getSessionBypass(SESSION, OWNER)).toBe(false)
    expect(await getSessionBypass(OTHER, OWNER)).toBe(true)
  }, 20_000)
})
