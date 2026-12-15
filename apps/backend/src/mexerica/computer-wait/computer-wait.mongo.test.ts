// MEP-796 against a real MongoDB: one record per intent, the gate and the cancel racing for
// the same send, a deadline nothing moves, and the sweep that expires, recovers and repairs.
// The conditional updates are the guarantee, so a fake collection would only echo them.
// Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentMessages } from '@/lib/agent/db'
import { agentConversations } from '@/lib/agent/db/shared'
import {
  clearPendingUserMessages,
  drainPendingUserMessages,
  enqueuePendingUserMessage,
} from '@/lib/agent/pending-messages'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { closeDb, connectDb } from '@/lib/db'

import { queuedTurnEnded, sweepComputerWaits } from './delivery'
import { dismissComputerWaitDraft, recoverableComputerWaits } from './queries'
import { configureComputerWaitReceipts } from './receipts'
import { nextQueueSequence } from './sequence'
import {
  COMPUTER_WAIT_MAX_MS,
  acceptComputerWait,
  computerWaits,
  setupComputerWaitIndexes,
  stampComputerWait,
} from './store'
import {
  beginComputerWaitDispatch,
  cancelComputerWait,
  findComputerWait,
  markComputerWaitDispatched,
  settleComputerWait,
} from './transitions'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

const owner = new ObjectId().toHexString()
const other = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const deviceId = 'mac-1'
const runtimeId = `local_${owner}_${deviceId}`
const sessionId = `computer-wait-${teamId}`
const T0 = new Date('2026-12-15T12:00:00.000Z')
const at = (ms: number) => new Date(T0.getTime() + ms)
const scope = { teamId, sessionId, actorUserId: owner }

let seq = 0
const sendOf = (text = 'Revise as alterações do projeto.'): PendingUserMessage => {
  const id = `msg-${++seq}-${new ObjectId().toHexString()}`

  return {
    id,
    source: 'app',
    actorUserId: owner,
    renderedText: text.slice(0, 4_000),
    receivedAt: T0.toISOString(),
    chat: {
      streamId: `stream-${id}`,
      locale: 'pt-BR',
      localTools: true,
      message: { id, role: 'user', parts: [{ type: 'text', text }] },
    },
  }
}
const accept = async (item: PendingUserMessage, now = T0, intentId = `intent-${item.id}`) =>
  acceptComputerWait(
    {
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId,
      runtimeId,
      item,
      queueSequence: await nextQueueSequence(owner, sessionId, teamId),
    },
    now,
  )
const queuedIds = async () => (await listPendingUserMessages(owner, sessionId)).map((m) => m.id)

describe.skipIf(!process.env.TEST_MONGODB_URI)('held sends for an offline computer', () => {
  beforeAll(async () => {
    await connectDb()
    await setupComputerWaitIndexes()
    // A runtime that cannot say whether it took a lost attempt: it is never sent again.
    configureComputerWaitReceipts({ ask: async () => 'uncertain' })
    await agentConversations().insertOne({
      sessionId,
      teamId,
      userId: owner,
      runtimeId,
      title: 'computer-wait-test',
      firstMessage: 'hi',
      messageCount: 0,
      createdAt: T0,
      lastActiveAt: T0,
    } as never)
  })

  beforeEach(async () => {
    await computerWaits().deleteMany({ teamId })
    await clearPendingUserMessages(owner, sessionId)
  })

  afterAll(async () => {
    await computerWaits().deleteMany({ teamId })
    await agentConversations().deleteMany({ sessionId })
    await agentMessages().deleteMany({ sessionId })
    await closeDb()
  })

  test('the deadline is 24 hours from acceptance, and the device is read from the runtime', async () => {
    const wait = await accept(sendOf())

    expect(wait.expiresAt.getTime() - wait.acceptedAt.getTime()).toBe(COMPUTER_WAIT_MAX_MS)
    expect(wait).toMatchObject({ status: 'waiting', deviceOwnerUserId: owner, deviceId })
  })

  test('the same intent accepted in parallel is one record; another payload under it is refused', async () => {
    const item = sendOf()
    const results = await Promise.all([accept(item), accept(item), accept(item)])

    expect(new Set(results.map((wait) => wait._id)).size).toBe(1)
    expect(await computerWaits().countDocuments({ messageId: item.id })).toBe(1)
    const conflicting = {
      ...item,
      chat: {
        ...item.chat!,
        message: {
          ...item.chat!.message,
          parts: [{ type: 'text' as const, text: 'Different content' }],
        },
      },
    }

    await expect(accept(conflicting)).rejects.toMatchObject({
      code: 'computer_wait_intent_conflict',
    })
    const dispatched = (await beginComputerWaitDispatch(results[0]!._id, T0))!

    await markComputerWaitDispatched(dispatched._id, dispatched.deliveryId!)
    expect(await accept(item)).toMatchObject({ _id: results[0]!._id, status: 'dispatched' })
  })

  test('the message is kept in full, past the queue preview', async () => {
    const long = 'x'.repeat(10_000)
    const wait = await accept(sendOf(long))
    const stored = await findComputerWait(wait._id)
    const part = stored?.item?.chat?.message.parts[0]

    expect(part?.type === 'text' ? part.text.length : 0).toBe(10_000)
  })

  test('of workers racing for one send, exactly one passes the gate', async () => {
    const wait = await accept(sendOf(), new Date())
    const passed = await Promise.all(
      Array.from({ length: 5 }, () => beginComputerWaitDispatch(wait._id)),
    )

    expect(passed.filter(Boolean)).toHaveLength(1)
    expect((await findComputerWait(wait._id))?.attempts).toBe(1)
  })

  test('a cancel and the gate racing: whichever lands first decides, never both', async () => {
    for (let round = 0; round < 10; round++) {
      const wait = await accept(sendOf(), new Date())
      const [cancel, gate] = await Promise.all([
        cancelComputerWait(wait._id, owner),
        beginComputerWaitDispatch(wait._id),
      ])
      const status = (await findComputerWait(wait._id))?.status

      if (cancel === 'cancelled') {
        expect(gate).toBeNull()
        expect(status).toBe('cancelled')
      } else {
        expect(cancel).toBe('started')
        expect(gate?.status).toBe('dispatching')
      }
    }
  })

  test('only the sender cancels, a repeat is the same cancel, and a cancelled send never starts', async () => {
    const wait = await accept(sendOf(), new Date())

    expect(await cancelComputerWait(wait._id, other)).toBe('gone')
    expect(await cancelComputerWait(wait._id, owner)).toBe('cancelled')
    expect(await cancelComputerWait(wait._id, owner)).toBe('cancelled')
    expect(await beginComputerWaitDispatch(wait._id)).toBeNull()
    expect((await findComputerWait(wait._id))?.status).toBe('cancelled')
  })

  test('at the deadline nothing starts it, however it is woken', async () => {
    const wait = await accept(sendOf())

    const justInTime = await accept(sendOf())

    expect(
      await beginComputerWaitDispatch(justInTime._id, at(COMPUTER_WAIT_MAX_MS - 1)),
    ).not.toBeNull()
    expect(await beginComputerWaitDispatch(wait._id, at(COMPUTER_WAIT_MAX_MS))).toBeNull()
    expect(await beginComputerWaitDispatch(wait._id, at(COMPUTER_WAIT_MAX_MS + 1))).toBeNull()
    expect(await cancelComputerWait(wait._id, owner, at(COMPUTER_WAIT_MAX_MS))).toBe('expired')
  })

  test('a start the runtime refused after the deadline expires instead of waiting again', async () => {
    const wait = await accept(sendOf())

    const attempt = await beginComputerWaitDispatch(wait._id, at(1_000))

    await settleComputerWait(
      wait._id,
      'expired',
      'computer_wait_deadline',
      at(COMPUTER_WAIT_MAX_MS + 5),
      attempt!.deliveryId,
    )
    expect((await findComputerWait(wait._id))?.status).toBe('expired')
  })

  test('the sweep expires an overdue send: off the queue, said once, its draft kept', async () => {
    const item = sendOf()
    const wait = await accept(item)

    await enqueuePendingUserMessage(owner, sessionId, stampComputerWait(item, wait))
    // A computer that reconnects after a backend restart past the deadline changes nothing.
    await sweepComputerWaits(at(COMPUTER_WAIT_MAX_MS + 60 * 60_000))
    await sweepComputerWaits(at(COMPUTER_WAIT_MAX_MS + 2 * 60 * 60_000))

    expect(await queuedIds()).not.toContain(item.id)
    expect((await findComputerWait(wait._id))?.status).toBe('expired')
    const conversation = await agentConversations().findOne({ sessionId })
    const notices = conversation?.timelineEvents?.filter(
      (event) => event.kind === 'computer_wait_expired' && event.waitId === wait._id,
    )

    expect(notices).toHaveLength(1)
    // The send itself never joins the transcript: the agent never got it.
    expect(await agentMessages().countDocuments({ sessionId, messageId: item.id })).toBe(0)
    const recoverable = await recoverableComputerWaits(scope, at(COMPUTER_WAIT_MAX_MS + 1))

    expect(recoverable.map((entry) => entry._id)).toContain(wait._id)
    expect(await dismissComputerWaitDraft({ ...scope, actorUserId: other }, wait._id)).toBe(false)
    expect(await dismissComputerWaitDraft(scope, wait._id)).toBe(true)
    expect((await findComputerWait(wait._id))?.item).toBeUndefined()
  })

  test('a send the queue lost goes back from its record; one a turn took does not', async () => {
    const lost = sendOf()
    const lostWait = await accept(lost, new Date())
    const taken = sendOf()
    const takenWait = await accept(taken, new Date())

    await beginComputerWaitDispatch(takenWait._id)
    await sweepComputerWaits(new Date())

    const ids = await queuedIds()

    expect(ids).toContain(lost.id)
    expect(ids).not.toContain(taken.id)
    expect((await listPendingUserMessages(owner, sessionId))[0]?.computerWait?.waitId).toBe(
      lostWait._id,
    )
    await cancelComputerWait(lostWait._id, owner)
  })

  test('queue drains leave the wait and any later messages in order', async () => {
    const earlier = { ...sendOf(), queueSequence: await nextQueueSequence(owner, sessionId) }
    const held = sendOf()
    const wait = await accept(held, new Date())
    const later = { ...sendOf(), queueSequence: await nextQueueSequence(owner, sessionId) }

    await enqueuePendingUserMessage(owner, sessionId, earlier)
    await enqueuePendingUserMessage(owner, sessionId, later)
    await enqueuePendingUserMessage(owner, sessionId, stampComputerWait(held, wait))
    expect(await queuedIds()).toEqual([earlier.id, held.id, later.id])
    expect(
      (await drainPendingUserMessages(owner, sessionId, owner)).map((item) => item.id),
    ).toEqual([earlier.id])
    expect(await drainPendingUserMessages(owner, sessionId)).toEqual([])
    expect(await queuedIds()).toEqual([held.id, later.id])
  })

  test('stale dispatch with a remaining queue reference cannot reopen', async () => {
    const item = sendOf()
    const wait = await accept(item)

    await enqueuePendingUserMessage(owner, sessionId, stampComputerWait(item, wait))
    await beginComputerWaitDispatch(wait._id, at(1))
    await sweepComputerWaits(at(6 * 60_000))
    expect(await beginComputerWaitDispatch(wait._id, at(7 * 60_000))).toBeNull()
    expect(await findComputerWait(wait._id)).toMatchObject({
      status: 'failed',
      terminalReason: 'delivery_uncertain',
    })
  })

  test('a turn that ended cleanly delivered it; one that failed after starting is not sent again', async () => {
    const ok = sendOf()
    const okWait = await accept(ok, new Date())
    const failed = sendOf()
    const failedWait = await accept(failed, new Date())

    const okAttempt = await beginComputerWaitDispatch(okWait._id)

    await beginComputerWaitDispatch(failedWait._id)
    await markComputerWaitDispatched(okWait._id, okAttempt!.deliveryId!)
    await queuedTurnEnded(owner, sessionId, stampComputerWait(ok, okWait))
    await queuedTurnEnded(owner, sessionId, stampComputerWait(failed, failedWait))

    const delivered = await findComputerWait(okWait._id)
    const uncertain = await findComputerWait(failedWait._id)

    expect(delivered?.status).toBe('dispatched')
    expect(delivered?.item).toBeUndefined()
    expect(uncertain).toMatchObject({ status: 'failed', terminalReason: 'delivery_uncertain' })
    expect(await beginComputerWaitDispatch(failedWait._id)).toBeNull()
  })

  test('draft expiry erases the payload and never makes the original intent executable again', async () => {
    const item = sendOf()
    const wait = await accept(item)

    await cancelComputerWait(wait._id, owner, at(1))
    const afterRetention = at(31 * COMPUTER_WAIT_MAX_MS)

    await sweepComputerWaits(afterRetention)
    expect(await findComputerWait(wait._id)).toMatchObject({ status: 'cancelled' })
    expect((await findComputerWait(wait._id))?.item).toBeUndefined()
    expect(await accept(item, afterRetention)).toMatchObject({ _id: wait._id, status: 'cancelled' })
    expect(await beginComputerWaitDispatch(wait._id, afterRetention)).toBeNull()
  })

  test('the indexes hold one record per intent and per message', async () => {
    const indexes = await computerWaits().indexes()
    const byName = new Map(indexes.map((index) => [index.name, index]))

    expect(byName.get('computer_wait_intent_unique')?.unique).toBe(true)
    expect(byName.get('computer_wait_message_unique')?.unique).toBe(true)
    expect(byName.get('computer_wait_payload_purge')?.expireAfterSeconds).toBeUndefined()
    expect(
      indexes.some(
        (index) =>
          ('expiresAt' in index.key || 'purgeAt' in index.key) &&
          index.expireAfterSeconds !== undefined,
      ),
    ).toBe(false)
  })
})
