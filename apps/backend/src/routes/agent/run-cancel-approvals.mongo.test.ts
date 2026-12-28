// What a Stop leaves for the message queued behind the stopped turn, against a real MongoDB
// (MEP-393): the conversation's computer approvals end before that message starts, however long the
// computer takes to answer, and an approval given to it stays.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import * as grants from '@/lib/agent/devices/computer-access-grants'
import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { holderChannel, revokeAckChannel } from '@/lib/agent/devices/local-runtime/protocol'
import { agentDevices } from '@/lib/agent/devices/store'
import * as devices from '@/lib/agent/devices/store'
import { buildPendingUserMessage, enqueuePendingUserMessage } from '@/lib/agent/pending-messages'
import { takeLaunched } from '@/lib/agent/pending-queue'
import { startQueuedTurn } from '@/lib/agent/queued-turn'
import { claimAgentRunForSession, hasActiveAgentRunForSession } from '@/lib/agent/run-admission'
import { installQueuedTurnStarter, sessionReleased } from '@/lib/agent/session-released'
import { installTurnRunner } from '@/lib/agent/turn-runner'
import * as runtime from '@/lib/claude-code-preview/session-execution-state'
import { closeDb, connectDb, db } from '@/lib/db'

import { stopConversationTurn } from './run-cancel'

import type { ComputerAccessKind } from '@/lib/agent/devices/computer-access'

const teamId = new ObjectId().toHexString()
const owners: string[] = []
const undo: (() => void)[] = []

/** How the computer answers when asked to close what is open on it: after some ms, or not at all. */
type Answer = number | 'never' | 'offline'

/** A conversation whose turn holds an approval on its owner's computer, with a message behind it. */
async function running(answer: Answer) {
  const owner = new ObjectId().toHexString()
  const [sessionId, deviceId] = [`stop-${owner}`, `mac-${owner}`]
  const row = { createdAt: new Date(), updatedAt: new Date() }

  owners.push(owner)
  await agentDevices().insertOne({
    ...row,
    userId: owner,
    deviceId,
    label: 'Mac',
    platform: 'darwin',
    allowLocalExec: true,
  } as never)
  await agentConversations().insertOne({
    ...row,
    sessionId,
    userId: owner,
    teamId,
    title: sessionId,
    firstMessage: 'hi',
    messageCount: 2,
    claudeCodePreview: {},
    lastActiveAt: new Date(),
  } as never)
  const at = { sessionId, ownerUserId: owner, deviceId }
  const allow = (kind: ComputerAccessKind) =>
    grants.grantComputerAccessInConversation({ ...at, kind })
  const allowed = (kind: ComputerAccessKind) => grants.hasComputerAccessGrant({ ...at, kind })
  let cuts = 0

  if (answer !== 'offline')
    undo.push(
      await tunnelBus().subscribe(holderChannel(owner, deviceId), (raw) => {
        const { ackId } = JSON.parse(raw) as { ackId: string }

        cuts++
        if (answer !== 'never')
          setTimeout(() => {
            void tunnelBus().publish(
              revokeAckChannel(ackId),
              JSON.stringify({ ackId, closed: 1, remaining: 0 }),
            )
          }, answer)
      }),
    )
  await allow('terminal')
  await enqueuePendingUserMessage(owner, sessionId, {
    ...buildPendingUserMessage({ renderedText: 'next', source: 'app', actorUserId: owner }),
    chat: {
      streamId: 'next',
      message: { id: 'next', role: 'user', parts: [] },
      locale: 'en',
      localTools: false,
    },
  })
  const conversation = (await agentConversations().findOne({ sessionId }))!
  let free = false
  const stateSpy = spyOn(runtime, 'conversationExecutionState').mockImplementation(
    async () =>
      ({ schemaVersion: 2, state: free ? 'idle' : 'active', actions: { send: free } }) as never,
  )
  // The turn ends the moment it is told to, and its run lets the session go.
  const cancelSpy = spyOn(runtime, 'cancelConversationRuntime').mockImplementation(async () => {
    free = true
    sessionReleased(owner, sessionId)
    await Bun.sleep(20)
  })

  undo.push(() => {
    stateSpy.mockRestore()
    cancelSpy.mockRestore()
  })
  /** What the queued turn finds as it starts; it is then given an approval of its own. */
  const next = new Promise<boolean>((resolve) => {
    installQueuedTurnStarter(startQueuedTurn)
    installTurnRunner({
      hasActiveAgentRunForSession,
      claimAgentRunForSession,
      launchQueuedChatTurn: async (_conversation, item, release) => {
        const found = await allowed('terminal')

        await allow('screen')
        await takeLaunched(owner, sessionId, item)
        release()
        resolve(found)
      },
    })
  })

  return { conversation, allow, allowed, next, cancelSpy, cuts: () => cuts }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('Stop and the approvals of a conversation', () => {
  beforeAll(async () => {
    await connectDb()
    await grants.setupComputerAccessGrantIndexes()
  })

  afterEach(() => {
    installQueuedTurnStarter(null)
    for (const step of undo.splice(0)) step()
  })

  afterAll(async () => {
    const mine = { userId: { $in: owners } }

    await agentDevices().deleteMany(mine)
    await agentConversations().deleteMany(mine)
    await db()
      .collection('mexerica_computer_access_grants')
      .deleteMany({ ownerUserId: { $in: owners } })
    await closeDb()
  })

  test.each<Answer>([5, 1_000, 'never', 'offline'])(
    'the next message starts without them and keeps its own, with a computer that answers: %p',
    async (answer) => {
      const { conversation, allowed, next, cuts } = await running(answer)
      const since = performance.now()

      expect(await stopConversationTurn(conversation)).toBe('requested')
      // The person does not wait for the computer.
      expect(performance.now() - since).toBeLessThan(400)
      expect(await next).toBe(false)
      // Longer than the computer has to answer.
      await Bun.sleep(answer === 5 || answer === 'offline' ? 100 : 3_300)

      expect(await allowed('screen')).toBe(true)
      expect(cuts()).toBe(answer === 'offline' ? 0 : 1)
    },
    10_000,
  )

  test.each([
    [
      'the list of the computers it used',
      () => spyOn(grants, 'computerAccessGrantDevices').mockRejectedValue(new Error('gone')),
    ],
    [
      "the owner's computers",
      () =>
        spyOn(devices, 'agentDevices').mockImplementation(() => {
          throw new Error('gone')
        }),
    ],
    [
      "the conversation's approvals",
      () =>
        spyOn(grants, 'revokeComputerAccessGrantsForSession').mockRejectedValue(new Error('gone')),
    ],
    [
      "one computer's approvals",
      () => spyOn(grants, 'revokeComputerAccessGrants').mockRejectedValue(new Error('gone')),
    ],
  ])('a failure on %s does not leave them, nor the next message waiting', async (what, fail) => {
    const { conversation, next, cuts } = await running(5)
    const broken = fail()

    undo.push(() => broken.mockRestore())
    expect(await stopConversationTurn(conversation)).toBe('requested')
    expect(await next).toBe(false)
    await Bun.sleep(50)
    if (what !== "the owner's computers") expect(cuts()).toBe(1)
  })

  test('a database that does not answer never holds the Stop', async () => {
    const { conversation, cancelSpy } = await running(5)
    const answered = Promise.withResolvers<void>()
    const stuck = spyOn(grants, 'revokeComputerAccessGrantsForSession').mockReturnValue(
      answered.promise,
    )

    undo.push(() => {
      stuck.mockRestore()
      answered.resolve()
    })
    const since = performance.now()

    expect(await stopConversationTurn(conversation)).toBe('requested')
    expect(cancelSpy).toHaveBeenCalledTimes(1)
    expect(performance.now() - since).toBeLessThan(1_000)
  })
})
