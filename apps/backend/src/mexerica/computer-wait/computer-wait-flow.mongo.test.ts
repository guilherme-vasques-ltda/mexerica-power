// MEP-796 against a real MongoDB (and Redis, when the suite runs with it): the durable queue
// order shared by every replica, the runtime's answer for an attempt whose acknowledgement was
// lost, promotion of an ordinary queued send, files kept for a held send, and a first message
// that opens its conversation by waiting. Runs when TEST_MONGODB_URI is set.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { Collection, ObjectId } from 'mongodb'

import * as pendingMessages from '@/lib/agent/pending-messages'
import * as pendingQueue from '@/lib/agent/pending-queue'
import * as pendingReplace from '@/lib/agent/pending-replace'
import * as sessionReleased from '@/lib/agent/session-released'
import * as sessionExecutionState from '@/lib/claude-code-preview/session-execution-state'
import { startQueuedTurn } from '@/lib/agent/queued-turn'
import * as promotionGuards from './promotion-guards'
import * as reorderFence from './reorder-fence'

import { useConversationComputer } from '@/lib/test/doubles/conversation-computer'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { useStorage } from '@/lib/test/doubles/storage'
import { config } from '@/config'
import { agentMessages, getConversationBySessionId } from '@/lib/agent/db'
import { agentConversations } from '@/lib/agent/db/shared'
import {
  clearPendingUserMessages,
  enqueuePendingUserMessage,
  removePendingUserMessage,
} from '@/lib/agent/pending-messages'
import { listPendingUserMessages, takePendingUserMessages } from '@/lib/agent/pending-queue'
import { reorderPendingUserMessages } from '@/lib/agent/pending-reorder'
import { turnRunner } from '@/lib/agent/turn-runner'
import { closeDb, connectDb } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { projects } from '@/mexerica/projects/store'
import { fileTransferGroups, fileTransferItems } from '@/models'
import { cancelQueuedComputerWait, takeOwnQueued } from '@/routes/agent/routes-conversation-queue'

import { reorderOwnQueued } from '../message-queue-store'

import { admitComputerWait } from './admission'
import { releaseAttachments } from './attachments'
import { queuedTurnEnded, sweepComputerWaits } from './delivery'
import { authorizeComputerWaitPrompt } from './dispatch'
import { promoteQueuedSend } from './promotion'
import {
  beforeMissingComputerWait,
  computerWaitBarrier,
  stabilizeBeforeComputerWait,
} from './barrier'
import {
  dismissComputerWaitDraft,
  heldMessageExists,
  purgeComputerWaitPayloads,
  queuedComputerWaitInput,
  recoverAbandonedComputerWait,
} from './queries'
import { promotionOriginalOf } from './rules'
import { createComputerWaitRoutes } from './routes'
import { configureComputerWaitReceipts, reconcileComputerWait } from './receipts'
import { nextQueueSequence } from './sequence'
import * as storeModule from './store'
import {
  acceptComputerWait,
  computerWaits,
  setupComputerWaitIndexes,
  stampComputerWait,
} from './store'
import { abandonPromotion, abandonReorderedPromotions } from './promotion-guards'
import {
  beginComputerWaitDispatch,
  cancelComputerWait,
  findComputerWait,
  markComputerWaitDispatched,
} from './transitions'

import type { ReceiptState } from './receipts'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { ProjectDoc } from '@/mexerica/projects/schema'
import type { AuthVariables } from '@/middleware/auth'
import type { UIMessage } from 'ai'

const owner = new ObjectId().toHexString()
const other = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const runtimeId = `local_${owner}_mac-2`
const sessionId = `computer-wait-flow-${teamId}`
const refreshed: string[] = []

useConversationComputer({
  canReplyIn: async () => true,
  usableConversationComputer: async () => ({}) as never,
})
useIdentity({ getTeamMembership: async () => ({ role: 'member' }) as never })
useStorage({
  getStorageProvider: () =>
    ({
      refreshObject: async (ref: { key: string }) => {
        refreshed.push(ref.key)
      },
    }) as never,
})
useClaudeCodePreviewRuntime({
  // The computer is offline: placement authorized, nothing reachable.
  resolveConversationChatRuntime: async () => {
    throw new AppError(409, 'runtime_offline', 'offline', {
      runtimeId,
      runtimeLabel: 'Claude Code in MacBook',
    })
  },
})

let n = 0
const sendOf = (text = 'Revise o projeto.', extra: Partial<PendingUserMessage> = {}) => {
  const id = `flow-${++n}-${new ObjectId().toHexString()}`

  return {
    id,
    source: 'app',
    actorUserId: owner,
    renderedText: text,
    receivedAt: new Date().toISOString(),
    chat: {
      streamId: `stream-${id}`,
      locale: 'pt-BR',
      localTools: false,
      message: { id, role: 'user', parts: [{ type: 'text', text }] },
    },
    ...extra,
  } satisfies PendingUserMessage as PendingUserMessage
}
const hold = async (item: PendingUserMessage) => {
  const wait = await acceptComputerWait({
    teamId,
    sessionId,
    ownerUserId: owner,
    actorUserId: owner,
    intentId: `intent-${item.id}`,
    runtimeId,
    item,
    queueSequence: await nextQueueSequence(owner, sessionId, teamId),
  })

  await enqueuePendingUserMessage(owner, sessionId, stampComputerWait(wait.item!, wait))

  return wait
}
const ordinary = async () => {
  const item = { ...sendOf(), queueSequence: await nextQueueSequence(owner, sessionId) }

  await enqueuePendingUserMessage(owner, sessionId, item)

  return item
}
const queuedIds = async () => (await listPendingUserMessages(owner, sessionId)).map((m) => m.id)
const conversation = async () => (await getConversationBySessionId(sessionId))!

describe.skipIf(!process.env.TEST_MONGODB_URI)('held sends: order, receipts, promotion', () => {
  let answer: ReceiptState | null = 'unsent'
  const persisted: string[] = []

  beforeAll(async () => {
    await connectDb()
    await setupComputerWaitIndexes()
    configureComputerWaitReceipts({
      ask: async () => answer,
      persistAccepted: async (wait) => {
        persisted.push(wait._id)
      },
    })
    await agentConversations().insertOne({
      sessionId,
      teamId,
      userId: owner,
      runtimeId,
      runtimeLabel: 'Claude Code in MacBook',
      title: 'flow',
      firstMessage: 'hi',
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
    } as never)
  })

  beforeEach(async () => {
    await computerWaits().deleteMany({ teamId })
    await clearPendingUserMessages(owner, sessionId)
    answer = 'unsent'
  })

  afterAll(async () => {
    await computerWaits().deleteMany({ teamId })
    await agentConversations().deleteMany({ teamId })
    await agentMessages().deleteMany({ sessionId })
    await closeDb()
  })

  test('replicas taking positions at once each get their own, in one increasing order', async () => {
    const taken = await Promise.all(
      Array.from({ length: 25 }, () => nextQueueSequence(owner, sessionId, teamId)),
    )
    const sorted = [...taken].sort((a, b) => a - b)

    expect(new Set(taken).size).toBe(25)
    expect(sorted.at(-1)! - sorted[0]!).toBe(24)
  })

  test('held and ordinary sends keep their admission order, whatever order they reach the queue', async () => {
    const a = { ...sendOf(), queueSequence: await nextQueueSequence(owner, sessionId) }
    const heldItem = sendOf()
    const wait = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: `intent-${heldItem.id}`,
      runtimeId,
      item: heldItem,
      queueSequence: await nextQueueSequence(owner, sessionId, teamId),
    })
    const b = { ...sendOf(), queueSequence: await nextQueueSequence(owner, sessionId) }

    // Another replica stored B first, then A; the held reference arrives last.
    await enqueuePendingUserMessage(owner, sessionId, b)
    await enqueuePendingUserMessage(owner, sessionId, a)
    await enqueuePendingUserMessage(owner, sessionId, stampComputerWait(wait.item!, wait))
    expect(await queuedIds()).toEqual([a.id, heldItem.id, b.id])
  })

  test('a held send the queue lost blocks what came after it, and goes back in its place', async () => {
    const a = await ordinary()
    const heldItem = sendOf()
    const wait = await hold(heldItem)
    const b = await ordinary()
    const c = await hold(sendOf())

    // A replica restarted with an empty in-memory queue, or Redis lost the list.
    await clearPendingUserMessages(owner, sessionId)
    await enqueuePendingUserMessage(owner, sessionId, b)
    await enqueuePendingUserMessage(owner, sessionId, a)
    const queue = await listPendingUserMessages(owner, sessionId)

    expect((await computerWaitBarrier(owner, sessionId))?._id).toBe(wait._id)
    expect(
      (await beforeMissingComputerWait(owner, sessionId, queue)).map((entry) => entry.id),
    ).toEqual([a.id])
    await sweepComputerWaits(new Date())
    expect(await queuedIds()).toEqual([a.id, heldItem.id, b.id, c.item!.id])
  })

  test('repairs fifty lost held references in order, behind an expired head until it settles', async () => {
    const head = await hold(sendOf())
    const tail = await Promise.all(Array.from({ length: 50 }, () => hold(sendOf())))
    const later = await ordinary()
    const sorted = [...tail].sort((a, b) => a.queueSequence! - b.queueSequence!)
    const now = new Date()

    await computerWaits().updateOne({ _id: head._id }, { $set: { expiresAt: now } })
    await clearPendingUserMessages(owner, sessionId)
    await enqueuePendingUserMessage(owner, sessionId, later)
    expect(await beforeMissingComputerWait(owner, sessionId, [later])).toEqual([])
    await sweepComputerWaits(now)
    expect((await findComputerWait(head._id))?.status).toBe('expired')
    expect(await queuedIds()).toEqual([...sorted.map((wait) => wait.messageId), later.id])
  })

  test('a dispatching record blocks newer sends before a sweeper marks the missing acknowledgement', async () => {
    const wait = await hold(sendOf())
    const later = await ordinary()

    await beginComputerWaitDispatch(wait._id)
    expect(await beforeMissingComputerWait(owner, sessionId, [later])).toEqual([])
    expect(
      await beforeMissingComputerWait(
        owner,
        sessionId,
        await listPendingUserMessages(owner, sessionId),
      ),
    ).toEqual([])
  })

  test('a stale unsent receipt cannot remove the queue reference of a newer attempt', async () => {
    const wait = await hold(sendOf())
    const first = await beginComputerWaitDispatch(wait._id)
    const entered = Promise.withResolvers<void>()
    const delayed = Promise.withResolvers<ReceiptState>()

    configureComputerWaitReceipts({
      ask: async () => {
        entered.resolve()

        return await delayed.promise
      },
    })
    const stale = reconcileComputerWait(wait._id, { ending: true })

    try {
      await entered.promise
      configureComputerWaitReceipts({ ask: async () => 'unsent' })
      expect(await reconcileComputerWait(wait._id, { ending: true })).toBe('waiting')
      const next = await beginComputerWaitDispatch(wait._id)

      expect(next?.deliveryId).not.toBe(first?.deliveryId)
      delayed.resolve('unsent')
      expect(await stale).toBeNull()
      expect(await queuedIds()).toContain(wait.messageId)
      expect(await findComputerWait(wait._id)).toMatchObject({
        status: 'dispatching',
        deliveryId: next?.deliveryId,
      })
    } finally {
      delayed.resolve('unsent')
      await stale
      configureComputerWaitReceipts({ ask: async () => answer })
    }
  })

  test('acceptance survives a failed transcript write without asking or dispatching again', async () => {
    const wait = await hold(sendOf())
    const attempt = (await beginComputerWaitDispatch(wait._id))!

    await expect(
      markComputerWaitDispatched(wait._id, attempt.deliveryId!, new Date(), async () => {
        throw new Error('transcript temporarily unavailable')
      }),
    ).rejects.toThrow('transcript temporarily unavailable')
    expect(await findComputerWait(wait._id)).toMatchObject({
      status: 'dispatching',
      runtimeAcceptedAt: expect.any(Date),
    })
    // The runtime is offline by the time the next backend instance can resume persistence.
    answer = null
    expect(await reconcileComputerWait(wait._id, { ending: true })).toBe('dispatched')
    expect(persisted).toContain(wait._id)
    expect(await beginComputerWaitDispatch(wait._id)).toBeNull()
  })

  test('a lost acknowledgement the runtime says never ran waits again, with a new delivery id', async () => {
    const before = await ordinary()
    const heldItem = sendOf()
    const wait = await hold(heldItem)
    const after = await ordinary()
    const first = await beginComputerWaitDispatch(wait._id)

    // The turn ended without the acknowledgement; its queue entry is gone.
    await clearPendingUserMessages(owner, sessionId)
    await enqueuePendingUserMessage(owner, sessionId, after)
    await enqueuePendingUserMessage(owner, sessionId, before)
    answer = null
    expect(await reconcileComputerWait(wait._id, { ending: true })).toBe('pending')
    // Unresolved, it still holds back what was sent after it.
    expect(
      (
        await beforeMissingComputerWait(
          owner,
          sessionId,
          await listPendingUserMessages(owner, sessionId),
        )
      ).map((entry) => entry.id),
    ).toEqual([before.id])
    answer = 'unsent'
    expect(await reconcileComputerWait(wait._id, { ending: true })).toBe('waiting')
    expect(await queuedIds()).toEqual([before.id, heldItem.id, after.id])
    const second = await beginComputerWaitDispatch(wait._id)

    expect(second?.deliveryId).toBeDefined()
    expect(second?.deliveryId).not.toBe(first?.deliveryId)
  })

  test('a lost acknowledgement the runtime accepted is delivered once, never sent again', async () => {
    const heldItem = sendOf()
    const wait = await hold(heldItem)

    await beginComputerWaitDispatch(wait._id)
    answer = 'accepted'
    expect(await reconcileComputerWait(wait._id, { ending: true })).toBe('dispatched')
    expect(persisted).toContain(wait._id)
    expect(await findComputerWait(wait._id)).toMatchObject({ status: 'dispatched' })
    expect(await queuedIds()).not.toContain(heldItem.id)
    expect(await beginComputerWaitDispatch(wait._id)).toBeNull()
    // A second reconnect asking again changes nothing.
    expect(await reconcileComputerWait(wait._id)).toBeNull()
  })

  test('an attempt the runtime cannot account for becomes manual recovery, never a replay', async () => {
    const wait = await hold(sendOf())

    await beginComputerWaitDispatch(wait._id)
    answer = 'uncertain'
    expect(await reconcileComputerWait(wait._id, { ending: true })).toBe('uncertain')
    expect(await findComputerWait(wait._id)).toMatchObject({
      status: 'failed',
      terminalReason: 'delivery_uncertain',
    })
    expect(await beginComputerWaitDispatch(wait._id)).toBeNull()
  })

  test('an unreachable receipt becomes manual recovery at the original deadline', async () => {
    const wait = await hold(sendOf())
    const later = await ordinary()

    await beginComputerWaitDispatch(wait._id)
    answer = null
    expect(
      await reconcileComputerWait(wait._id, {
        ending: true,
        now: new Date(wait.expiresAt.getTime() - 1),
      }),
    ).toBe('pending')
    expect(
      await reconcileComputerWait(wait._id, {
        ending: true,
        now: wait.expiresAt,
      }),
    ).toBe('uncertain')
    expect(await queuedIds()).toEqual([later.id])
    expect(await beginComputerWaitDispatch(wait._id)).toBeNull()
  })

  test('the gate hands the runtime this attempt’s delivery id, not the record id', async () => {
    const heldItem = sendOf()
    const wait = await hold(heldItem)
    const stamped = stampComputerWait(wait.item!, wait)
    const delivery = await authorizeComputerWaitPrompt(stamped, {
      sessionId,
      ownerUserId: owner,
      teamId,
      actorUserId: owner,
      runtimeId,
    })

    expect(delivery.id).not.toBe(wait._id)
    expect((await findComputerWait(wait._id))?.deliveryId).toBe(delivery.id)
  })

  test('a queued send in its short grace becomes a held send in its own place', async () => {
    const a = await ordinary()
    const target = {
      ...sendOf('Envie quando voltar'),
      queueSequence: await nextQueueSequence(owner, sessionId),
      offlineSince: new Date().toISOString(),
      attempts: 1,
    }
    const b = await ordinary()

    await enqueuePendingUserMessage(owner, sessionId, target)
    const args = {
      conversation: await conversation(),
      userId: owner,
      messageId: target.id,
      intentId: `promote-${target.id}`,
      expectedRuntimeId: runtimeId,
    }

    await expect(
      promoteQueuedSend({ ...args, expectedRuntimeId: runtimeId + '-other' }),
    ).rejects.toMatchObject({ code: 'computer_wait_not_eligible' })
    const promoted = await promoteQueuedSend(args)
    const queue = await listPendingUserMessages(owner, sessionId)

    expect(queue.map((entry) => entry.id)).toEqual([a.id, target.id, b.id])
    expect(queue[1]?.computerWait?.waitId).toBe(promoted.waitId)
    expect(queue[1]?.queueSequence).toBe(target.queueSequence)
    const wait = await findComputerWait(promoted.waitId)

    expect(wait).toMatchObject({ status: 'waiting', promoted: true })
    expect(wait?.queueSequence).toBe(target.queueSequence)
    expect(wait?.item?.offlineSince).toBeUndefined()
    // A retried request is the same promotion; a launch that read the old copy will not run it.
    expect((await promoteQueuedSend(args)).waitId).toBe(promoted.waitId)
    expect(await heldMessageExists(teamId, sessionId, target.id)).toBe(true)
  })

  test('promotion and repair keep the position the sender explicitly reordered', async () => {
    const a = await ordinary()
    const b = await ordinary()
    const after = await ordinary()

    expect(await reorderPendingUserMessages(owner, sessionId, [b.id, a.id])).toBeTrue()
    const promoted = await promoteQueuedSend({
      conversation: await conversation(),
      userId: owner,
      messageId: a.id,
      intentId: `promote-${a.id}`,
    })

    expect((await findComputerWait(promoted.waitId))?.queueSequence).toBe(b.queueSequence)
    const queue = await listPendingUserMessages(owner, sessionId)
    const ref = queue[1]!

    expect(await takePendingUserMessages(owner, sessionId, [ref])).toEqual([ref])
    await expect(
      reorderPendingUserMessages(owner, sessionId, [after.id, b.id]),
    ).rejects.toMatchObject({
      code: 'computer_wait_not_eligible',
    })
    await sweepComputerWaits()
    expect(await queuedIds()).toEqual([b.id, a.id, after.id])
  })

  test('a stale take-back or drain cannot remove a promoted queue entry', async () => {
    const target = await ordinary()
    const promoted = await promoteQueuedSend({
      conversation: await conversation(),
      userId: owner,
      messageId: target.id,
      intentId: `promote-${target.id}`,
    })

    expect(await removePendingUserMessage(owner, sessionId, target.id)).toBeFalse()
    expect(await takePendingUserMessages(owner, sessionId, [target])).toEqual([])
    expect((await listPendingUserMessages(owner, sessionId))[0]?.computerWait?.waitId).toBe(
      promoted.waitId,
    )
  })

  test('promotion is refused while a turn holds the session, and for a teammate', async () => {
    const target = await ordinary()
    const release = await turnRunner.claimAgentRunForSession(owner, sessionId)
    const args = {
      conversation: await conversation(),
      userId: owner,
      messageId: target.id,
      intentId: `busy-${target.id}`,
    }

    await expect(promoteQueuedSend(args)).rejects.toMatchObject({
      code: 'computer_wait_session_busy',
    })
    release?.()
    await expect(
      promoteQueuedSend({ ...args, userId: other, intentId: `other-${target.id}` }),
    ).rejects.toMatchObject({ code: 'computer_wait_not_eligible' })
    expect(await computerWaits().countDocuments({ messageId: target.id })).toBe(0)
  })

  test('a first message opens its conversation as a shell pinned to the chosen computer', async () => {
    const newSession = `first-${new ObjectId().toHexString()}`
    const message = {
      id: `first-${new ObjectId().toHexString()}`,
      role: 'user',
      parts: [{ type: 'text', text: 'Primeira mensagem' }],
    } as UIMessage
    const request = {
      teamId,
      body: {
        id: newSession,
        messages: [message],
        runtimeId,
        computerWait: { intentId: 'i1' },
        initialSessionConfig: { model: 'fixture-model' },
      },
      conversation: null,
      runOwnerUserId: owner,
      userId: owner,
      streamId: 'stream-first',
      readOnlyResume: false,
      clientView: [message],
      context: { locale: 'pt-BR', localTools: false, signedIn: true as const },
      credentialAccess: undefined,
    }
    const reply = await admitComputerWait('i1', request)
    const shell = await getConversationBySessionId(newSession)

    expect(reply).toMatchObject({ status: 'queued', conversationCreated: true })
    expect(shell).toMatchObject({ userId: owner, teamId, runtimeId })
    expect((await findComputerWait(reply.waitId))?.item?.chat?.initialSessionConfig).toEqual({
      model: 'fixture-model',
    })
    expect(await agentMessages().countDocuments({ sessionId: newSession })).toBe(0)
    expect((await listPendingUserMessages(owner, newSession))[0]?.computerWait?.waitId).toBe(
      reply.waitId,
    )
    // The same request again, now that the shell exists, is the same wait.
    const again = await admitComputerWait('i1', {
      ...request,
      conversation: shell,
    })

    expect(again.waitId).toBe(reply.waitId)
    await clearPendingUserMessages(owner, newSession)
  })

  test('a first message keeps its project and its list of connections while it waits', async () => {
    const sessionId = randomUUID()
    const projectId = randomUUID()
    const app = new Hono<{ Variables: AuthVariables }>()

    app.use(async (c, next) => {
      c.set('userId', owner)
      c.set('sessionId', 'signed-in-app')
      await next()
    })
    app.route(
      '/',
      createComputerWaitRoutes(() => true),
    )
    await projects().insertOne({
      _id: projectId,
      teamId,
      createdBy: owner,
      visibility: 'private',
      memberIds: [],
    } as unknown as ProjectDoc)
    try {
      const response = await app.request(`/conversations/${sessionId}/computer-waits`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: sessionId,
          teamId,
          runtimeId,
          messages: [
            { id: randomUUID(), role: 'user', parts: [{ type: 'text', text: 'No projeto' }] },
          ],
          computerWait: { intentId: 'p1' },
          mexericaProjectId: projectId,
          credentialAccess: { githubInstallationIds: [] },
        }),
      })

      expect(response.status).toBe(202)
      const opened = await getConversationBySessionId(sessionId)

      expect(opened?.mexericaProjectId).toBe(projectId)
      expect(opened?.credentialAccess?.githubInstallationIds).toEqual([])
    } finally {
      await projects().deleteOne({ _id: projectId })
      await clearPendingUserMessages(owner, sessionId)
    }
  })

  test('files: only the sender’s finished uploads are held, kept past their day, then released', async () => {
    refreshed.length = 0
    const groupId = new ObjectId()
    const dayLeft = new Date(Date.now() + 24 * 60 * 60_000)
    const group = {
      _id: groupId,
      teamId: new ObjectId(teamId),
      userId: owner,
      direction: 'upload',
      status: 'ready',
      storageProvider: 's3',
      createdAt: new Date(),
      expiresAt: dayLeft,
    }
    const item = {
      _id: new ObjectId(),
      groupId,
      teamId: new ObjectId(teamId),
      fileName: 'plano.pdf',
      declaredSize: 10,
      contentType: 'application/pdf',
      storageProvider: 's3',
      bucket: 'b',
      region: 'r',
      objectKey: `transfers/${teamId}/plano`,
      status: 'ready',
      createdAt: new Date(),
      expiresAt: dayLeft,
    }

    await fileTransferGroups().insertOne(group as never)
    await fileTransferItems().insertOne(item as never)
    const message = {
      id: `files-${new ObjectId().toHexString()}`,
      role: 'user',
      parts: [
        { type: 'text', text: 'Veja o anexo' },
        { type: 'transfer-upload', groupId: groupId.toHexString(), status: 'ready', files: [] },
      ],
    } as unknown as UIMessage
    const request = {
      body: {
        id: sessionId,
        messages: [message],
        runtimeId,
        computerWait: { intentId: `files-${message.id}` },
      },
      conversation: await conversation(),
      runOwnerUserId: owner,
      userId: owner,
      streamId: 'stream-files',
      readOnlyResume: false,
      clientView: [message],
      context: { locale: 'pt-BR', localTools: false, signedIn: true as const },
      credentialAccess: undefined,
    }

    // A teammate cannot hold someone else's upload.
    await expect(
      admitComputerWait(`x-${message.id}`, { ...request, userId: other }),
    ).rejects.toMatchObject({ code: 'computer_wait_attachment_unavailable' })
    // A failed second attachment rolls back the first binding and the new conversation.
    const refusedSession = `refused-${message.id}`
    const refused = {
      ...message,
      parts: [
        ...message.parts,
        { type: 'transfer-upload', groupId: new ObjectId().toHexString(), status: 'ready' },
      ],
    } as UIMessage

    await expect(
      admitComputerWait('refused', {
        ...request,
        teamId,
        body: { ...request.body, id: refusedSession, messages: [refused] },
        conversation: null,
        clientView: [refused],
      }),
    ).rejects.toMatchObject({ code: 'computer_wait_attachment_unavailable' })
    expect(await getConversationBySessionId(refusedSession)).toBeNull()
    expect(await fileTransferGroups().findOne({ _id: groupId })).not.toHaveProperty('retainedBy')

    const reply = await admitComputerWait(`files-${message.id}`, request)
    const wait = await findComputerWait(reply.waitId)
    const kept = await fileTransferGroups().findOne({ _id: groupId })

    expect(wait?.attachments).toEqual([
      { groupId: groupId.toHexString(), files: [{ fileName: 'plano.pdf', size: 10 }] },
    ])
    expect(kept!.expiresAt.getTime()).toBeGreaterThan(dayLeft.getTime() + 24 * 60 * 60_000)
    expect(kept!.retainedBy).toHaveLength(1)
    // Uploaded before the conversation existed (a first message): the hold binds it there.
    expect(kept!.sessionId).toBe(sessionId)
    const parts = wait?.item?.chat?.message.parts as unknown as { type: string }[]

    expect(parts.map((part) => part.type)).toEqual(['text', 'transfer-upload'])
    const refreshAt = new Date()

    await sweepComputerWaits(refreshAt)
    expect(refreshed).toEqual([item.objectKey])
    await sweepComputerWaits(new Date(refreshAt.getTime() + 12 * 60 * 60_000 - 1))
    expect(refreshed).toHaveLength(1)
    await sweepComputerWaits(new Date(refreshAt.getTime() + 12 * 60 * 60_000))
    expect(refreshed).toEqual([item.objectKey, item.objectKey])
    await fileTransferItems().updateOne({ _id: item._id }, { $set: { expiresAt: new Date(0) } })
    await expect(
      queuedComputerWaitInput(
        stampComputerWait(wait!.item!, wait!),
        { userId: owner, runtimeId, sessionId, teamId },
        owner,
      ),
    ).rejects.toMatchObject({ code: 'computer_wait_attachment_unavailable' })
    await releaseAttachments(wait!)
    const released = await fileTransferGroups().findOne({ _id: groupId })

    expect(released!.retainedBy).toEqual([])
    expect(released!.expiresAt.getTime()).toBeLessThan(dayLeft.getTime())
    await fileTransferGroups().deleteOne({ _id: groupId })
    await fileTransferItems().deleteMany({ groupId })
  })

  test('desktop data-attachment uploads work on held first sends and promoted queued sends', async () => {
    const firstGroup = new ObjectId()
    const promoGroup = new ObjectId()
    const dayLeft = new Date(Date.now() + 24 * 60 * 60_000)

    await fileTransferGroups().insertMany([
      {
        _id: firstGroup,
        teamId: new ObjectId(teamId),
        userId: owner,
        direction: 'upload',
        status: 'ready',
        storageProvider: 's3',
        createdAt: new Date(),
        expiresAt: dayLeft,
      },
      {
        _id: promoGroup,
        teamId: new ObjectId(teamId),
        userId: owner,
        direction: 'upload',
        status: 'ready',
        storageProvider: 's3',
        createdAt: new Date(),
        expiresAt: dayLeft,
      },
    ] as never)
    await fileTransferItems().insertMany([
      {
        _id: new ObjectId(),
        groupId: firstGroup,
        teamId: new ObjectId(teamId),
        fileName: 'primeiro.txt',
        declaredSize: 12,
        contentType: 'text/plain',
        storageProvider: 's3',
        bucket: 'b',
        region: 'r',
        objectKey: `transfers/${teamId}/primeiro`,
        status: 'ready',
        createdAt: new Date(),
        expiresAt: dayLeft,
      },
      {
        _id: new ObjectId(),
        groupId: promoGroup,
        teamId: new ObjectId(teamId),
        fileName: 'fila.txt',
        declaredSize: 20,
        contentType: 'text/plain',
        storageProvider: 's3',
        bucket: 'b',
        region: 'r',
        objectKey: `transfers/${teamId}/fila`,
        status: 'ready',
        createdAt: new Date(),
        expiresAt: dayLeft,
      },
    ] as never)

    const firstSession = `first-att-${new ObjectId().toHexString()}`
    const firstMsg = {
      id: `first-att-${new ObjectId().toHexString()}`,
      role: 'user',
      parts: [
        { type: 'text', text: 'Primeiro envio com anexo' },
        {
          type: 'data-attachment',
          data: {
            type: 'transfer-upload',
            groupId: firstGroup.toHexString(),
            status: 'ready',
            archive: true,
            archiveEntryCount: 7,
            files: [],
          },
        },
      ],
    } as unknown as UIMessage
    const firstReply = await admitComputerWait(`wait-${firstMsg.id}`, {
      teamId,
      body: {
        id: firstSession,
        messages: [firstMsg],
        runtimeId,
        computerWait: { intentId: `wait-${firstMsg.id}` },
      },
      conversation: null,
      runOwnerUserId: owner,
      userId: owner,
      streamId: 'stream-first-att',
      readOnlyResume: false,
      clientView: [firstMsg],
      context: { locale: 'pt-BR', localTools: false, signedIn: true as const },
      credentialAccess: undefined,
    })
    const firstWait = await findComputerWait(firstReply.waitId)

    expect(firstReply).toMatchObject({ status: 'queued', conversationCreated: true })
    expect(firstWait?.attachments).toEqual([
      { groupId: firstGroup.toHexString(), files: [{ fileName: 'primeiro.txt', size: 12 }] },
    ])
    expect(
      (firstWait?.item?.chat?.message.parts as unknown as { type: string }[]).map((p) => p.type),
    ).toEqual(['text', 'transfer-upload'])
    expect(
      (firstWait?.item?.chat?.message.parts as unknown as Record<string, unknown>[])[1],
    ).toMatchObject({
      type: 'transfer-upload',
      groupId: firstGroup.toHexString(),
      archive: true,
      archiveEntryCount: 7,
      status: 'ready',
    })

    const queuedId = `promo-att-${new ObjectId().toHexString()}`
    const queuedEntry = {
      id: queuedId,
      source: 'app' as const,
      actorUserId: owner,
      renderedText: 'Na fila com anexo',
      receivedAt: new Date().toISOString(),
      queueSequence: await nextQueueSequence(owner, sessionId),
      chat: {
        streamId: `stream-${queuedId}`,
        locale: 'pt-BR',
        localTools: false,
        message: {
          id: queuedId,
          role: 'user' as const,
          parts: [
            { type: 'text', text: 'Na fila com anexo' },
            {
              type: 'data-attachment',
              data: {
                type: 'transfer-upload',
                groupId: promoGroup.toHexString(),
                status: 'ready',
                files: [],
              },
            },
          ],
        },
      },
    }

    await enqueuePendingUserMessage(owner, sessionId, queuedEntry as never)
    const promoted = await promoteQueuedSend({
      conversation: await conversation(),
      userId: owner,
      messageId: queuedId,
      intentId: `promote-${queuedId}`,
      expectedRuntimeId: runtimeId,
    })
    const promoWait = await findComputerWait(promoted.waitId)

    expect(promoWait?.attachments).toEqual([
      { groupId: promoGroup.toHexString(), files: [{ fileName: 'fila.txt', size: 20 }] },
    ])
    expect(
      (promoWait?.item?.chat?.message.parts as unknown as { type: string }[]).map((p) => p.type),
    ).toEqual(['text', 'transfer-upload'])

    // A non-transfer data-attachment payload must remain ineligible.
    const invalidId = `bad-att-${new ObjectId().toHexString()}`

    await enqueuePendingUserMessage(owner, sessionId, {
      ...queuedEntry,
      id: invalidId,
      queueSequence: await nextQueueSequence(owner, sessionId),
      chat: {
        ...queuedEntry.chat,
        message: {
          id: invalidId,
          role: 'user',
          parts: [{ type: 'data-attachment', data: { type: 'other' } }],
        },
      },
    } as never)
    await expect(
      promoteQueuedSend({
        conversation: await conversation(),
        userId: owner,
        messageId: invalidId,
        intentId: `promote-${invalidId}`,
        expectedRuntimeId: runtimeId,
      }),
    ).rejects.toMatchObject({ code: 'computer_wait_not_eligible' })

    await clearPendingUserMessages(owner, firstSession)
    await fileTransferGroups().deleteMany({ _id: { $in: [firstGroup, promoGroup] } })
    await fileTransferItems().deleteMany({ groupId: { $in: [firstGroup, promoGroup] } })
  })

  test('promotion survives a sweeper repair between Mongo commit and queue replacement', async () => {
    const target = {
      ...sendOf('Promocao com sweep concorrente'),
      queueSequence: await nextQueueSequence(owner, sessionId),
    }

    await enqueuePendingUserMessage(owner, sessionId, target)
    const original = pendingReplace.replacePendingEntry
    let raced = false
    const spy = spyOn(pendingReplace, 'replacePendingEntry').mockImplementation(async (...args) => {
      if (!raced) {
        raced = true
        // Simulate a delayed sweeper repairing a stalled promotion before queue replacement finishes.
        await sweepComputerWaits(new Date(Date.now() + 15_000))
      }

      return await original(...args)
    })

    try {
      const promoted = await promoteQueuedSend({
        conversation: await conversation(),
        userId: owner,
        messageId: target.id,
        intentId: `promote-race-${target.id}`,
        expectedRuntimeId: runtimeId,
      })
      const wait = await findComputerWait(promoted.waitId)
      const queue = await listPendingUserMessages(owner, sessionId)

      expect(promoted.status).toBe('queued')
      expect(wait?.status).toBe('waiting')
      expect(wait?.item?.id).toBe(target.id)
      expect(queue.find((entry) => entry.id === target.id)?.computerWait?.waitId).toBe(
        promoted.waitId,
      )
    } finally {
      spy.mockRestore()
    }
  })

  test('sender cancellation between Mongo commit and queue replacement leaves nothing queued', async () => {
    const target = {
      ...sendOf('Cancelar no meio da promocao'),
      queueSequence: await nextQueueSequence(owner, sessionId),
    }

    await enqueuePendingUserMessage(owner, sessionId, target)
    const original = pendingReplace.replacePendingEntry
    let raced = false
    const spy = spyOn(pendingReplace, 'replacePendingEntry').mockImplementation(async (...args) => {
      if (!raced) {
        raced = true
        expect(await cancelQueuedComputerWait(await conversation(), owner, target.id)).toBeTrue()
      }

      return await original(...args)
    })

    try {
      await expect(
        promoteQueuedSend({
          conversation: await conversation(),
          userId: owner,
          messageId: target.id,
          intentId: `promote-cancel-pre-${target.id}`,
          expectedRuntimeId: runtimeId,
        }),
      ).rejects.toMatchObject({ status: 404, code: 'not_found' })

      const wait = await computerWaits().findOne({ messageId: target.id })
      const queue = await listPendingUserMessages(owner, sessionId)

      expect(wait?.status).toBe('cancelled')
      expect(wait?.terminalReason).toBe('sender_cancelled')
      expect(queue.some((entry) => entry.id === target.id)).toBeFalse()
    } finally {
      spy.mockRestore()
    }
  })

  test('sender cancellation right after Redis swap drops the stamped copy instead of returning queued', async () => {
    const target = {
      ...sendOf('Cancelar logo apos carimbo no Redis'),
      queueSequence: await nextQueueSequence(owner, sessionId),
    }

    await enqueuePendingUserMessage(owner, sessionId, target)
    const original = pendingReplace.replacePendingEntry
    let raced = false
    const spy = spyOn(pendingReplace, 'replacePendingEntry').mockImplementation(async (...args) => {
      const replaced = await original(...args)

      if (!raced) {
        raced = true
        const wait = await computerWaits().findOne({ messageId: target.id })

        expect(wait?._id).toBeTruthy()
        expect(await cancelComputerWait(wait!._id, owner)).toBe('cancelled')
      }

      return replaced
    })

    try {
      await expect(
        promoteQueuedSend({
          conversation: await conversation(),
          userId: owner,
          messageId: target.id,
          intentId: `promote-cancel-post-${target.id}`,
          expectedRuntimeId: runtimeId,
        }),
      ).rejects.toMatchObject({ status: 404, code: 'not_found' })

      const wait = await computerWaits().findOne({ messageId: target.id })
      const queue = await listPendingUserMessages(owner, sessionId)

      expect(wait?.status).toBe('cancelled')
      expect(queue.some((entry) => entry.id === target.id)).toBeFalse()
    } finally {
      spy.mockRestore()
    }
  })

  test('take-back starting before Mongo commit cancels the committed wait so sweeper cannot revive it', async () => {
    const target = {
      ...sendOf('Cancelar durante takeOwnQueued'),
      queueSequence: await nextQueueSequence(owner, sessionId),
    }

    await enqueuePendingUserMessage(owner, sessionId, target)
    const original = pendingReplace.replacePendingEntry
    let raced = false
    const spy = spyOn(pendingReplace, 'replacePendingEntry').mockImplementation(async (...args) => {
      if (!raced) {
        raced = true
        // DELETE looked up no wait before Mongo committed, then removed the ordinary Redis entry
        // after commit via takeOwnQueued; follow-up sweep must not revive it.
        await takeOwnQueued(await conversation(), owner, target.id)
        await sweepComputerWaits()
      }

      return await original(...args)
    })

    try {
      await expect(
        promoteQueuedSend({
          conversation: await conversation(),
          userId: owner,
          messageId: target.id,
          intentId: `promote-takeown-${target.id}`,
          expectedRuntimeId: runtimeId,
        }),
      ).rejects.toMatchObject({ status: 404, code: 'not_found' })

      const wait = await computerWaits().findOne({ messageId: target.id })

      expect(wait?.status).toBe('cancelled')
      expect(
        (await listPendingUserMessages(owner, sessionId)).some((e) => e.id === target.id),
      ).toBeFalse()
    } finally {
      spy.mockRestore()
    }
  })

  test('restoreLost drops a swept entry if cancellation landed right before Redis write', async () => {
    const item = sendOf('Sweep cancel race')
    const wait = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: `sweep-cancel-${item.id}`,
      runtimeId,
      item,
      queueSequence: await nextQueueSequence(owner, sessionId),
    })

    const originalEnqueue = pendingMessages.enqueuePendingUserMessage
    let cancelledMidSweep = false
    const spy = spyOn(pendingMessages, 'enqueuePendingUserMessage').mockImplementation(
      async (...args) => {
        if (!cancelledMidSweep && args[2]?.id === item.id) {
          cancelledMidSweep = true
          await cancelComputerWait(wait._id, owner)
        }

        return await originalEnqueue(...args)
      },
    )

    try {
      await sweepComputerWaits()
      expect(cancelledMidSweep).toBeTrue()
      expect((await findComputerWait(wait._id))?.status).toBe('cancelled')
      expect(
        (await listPendingUserMessages(owner, sessionId)).some((e) => e.id === item.id),
      ).toBeFalse()
    } finally {
      spy.mockRestore()
    }
  })

  test('concurrent same-intent promotion retry waits for Redis swap and preserves reordered copy on conflict', async () => {
    const a = {
      ...sendOf('Primeira fila'),
      queueSequence: await nextQueueSequence(owner, sessionId),
    }
    const target = {
      ...sendOf('Promover com retry concorrente'),
      queueSequence: await nextQueueSequence(owner, sessionId),
    }

    await enqueuePendingUserMessage(owner, sessionId, a)
    await enqueuePendingUserMessage(owner, sessionId, target)

    const enteredSwap = Promise.withResolvers<void>()
    const finishSwap = Promise.withResolvers<void>()
    const original = pendingReplace.replacePendingEntry
    let paused = false
    const spy = spyOn(pendingReplace, 'replacePendingEntry').mockImplementation(async (...args) => {
      if (!paused) {
        paused = true
        enteredSwap.resolve()
        await finishSwap.promise
      }

      return await original(...args)
    })

    const intentId = `promote-concurrent-${target.id}`
    const retryPolling = Promise.withResolvers<'polling'>()
    const firstRejected = Promise.withResolvers<void>()
    const origFindOne = Reflect.get(Collection.prototype, 'findOne') as (
      this: Collection,
      filter: Record<string, unknown>,
      options?: unknown,
    ) => Promise<unknown>
    let retryReads = 0
    let readSpy: { mockRestore: () => void } | undefined
    const firstPromise = promoteQueuedSend({
      conversation: await conversation(),
      userId: owner,
      messageId: target.id,
      intentId,
      expectedRuntimeId: runtimeId,
    })
    let retryOutcome: Promise<unknown> | undefined

    try {
      await enteredSwap.promise
      // The third read of the intent is the retry inside its wait loop; hold it there.
      readSpy = spyOn(Collection.prototype, 'findOne').mockImplementation(async function (
        this: Collection,
        filter: Record<string, unknown>,
        options?: unknown,
      ) {
        if (filter.intentId === intentId && ++retryReads === 3) {
          retryPolling.resolve('polling')
          await firstRejected.promise
        }

        return await origFindOne.call(this, filter, options)
      } as never)
      retryOutcome = promoteQueuedSend({
        conversation: await conversation(),
        userId: owner,
        messageId: target.id,
        intentId,
        expectedRuntimeId: runtimeId,
      }).catch((error: unknown) => error)
      expect(await Promise.race([retryPolling.promise, retryOutcome])).toBe('polling')

      // A concurrent reorder write started before commit mutates the entry so promotion loses the swap.
      expect(
        await original(owner, sessionId, target, {
          ...target,
          queueSequence: (target.queueSequence ?? 0) + 10,
        }),
      ).toBeTrue()
      finishSwap.resolve()

      await expect(firstPromise).rejects.toMatchObject({ code: 'computer_wait_already_started' })
      firstRejected.resolve()
      expect(await retryOutcome).toMatchObject({ code: 'computer_wait_already_started' })
      // The ordinary entry remains intact in Redis instead of being deleted on conflict.
      expect((await listPendingUserMessages(owner, sessionId)).map((e) => e.id)).toEqual([
        a.id,
        target.id,
      ])
    } finally {
      finishSwap.resolve()
      firstRejected.resolve()
      await Promise.allSettled([firstPromise, retryOutcome])
      readSpy?.mockRestore()
      spy.mockRestore()
    }
  })

  test('drag reorder via mexerica-queue updates sequence so holding moved message stays ahead of skipped one', async () => {
    const a = await ordinary()
    const b = await ordinary()

    await reorderOwnQueued({ userId: owner, sessionId }, owner, [b.id, a.id])
    const promoted = await promoteQueuedSend({
      conversation: await conversation(),
      userId: owner,
      messageId: b.id,
      intentId: `promote-drag-${b.id}`,
      expectedRuntimeId: runtimeId,
    })
    const waitB = await findComputerWait(promoted.waitId)
    const queue = await listPendingUserMessages(owner, sessionId)

    expect(waitB?.queueSequence).toBe(a.queueSequence)
    expect(queue.map((e) => [e.id, e.queueSequence])).toEqual([
      [b.id, a.queueSequence],
      [a.id, b.queueSequence],
    ])
    // Even if held B is temporarily absent from Redis, the barrier must keep A blocked behind it.
    const withoutB = queue.filter((e) => e.id !== b.id)

    expect(await beforeMissingComputerWait(owner, sessionId, withoutB)).toEqual([])
  })

  test('take-back finishing before Mongo commit is never revived by a fresh sweep or returned queued', async () => {
    const target = {
      ...sendOf('Remover antes do commit'),
      queueSequence: await nextQueueSequence(owner, sessionId),
    }

    await enqueuePendingUserMessage(owner, sessionId, target)
    const { mongo } = await import('@/lib/db')
    const origWithSession = mongo.withSession.bind(mongo) as (
      ...args: unknown[]
    ) => Promise<unknown>
    let racedTake = false
    const sessionSpy = spyOn(mongo, 'withSession').mockImplementation((async (
      ...args: unknown[]
    ) => {
      if (!racedTake) {
        racedTake = true
        // takeOwnQueued removes the ordinary Redis entry and returns before Mongo commits.
        await takeOwnQueued(await conversation(), owner, target.id)
      }

      return await origWithSession(...args)
    }) as typeof mongo.withSession)

    const origReplace = pendingReplace.replacePendingEntry
    let racedSweep = false
    const replaceSpy = spyOn(pendingReplace, 'replacePendingEntry').mockImplementation(
      async (...args) => {
        if (!racedSweep) {
          racedSweep = true
          await sweepComputerWaits()
        }

        return await origReplace(...args)
      },
    )

    try {
      await expect(
        promoteQueuedSend({
          conversation: await conversation(),
          userId: owner,
          messageId: target.id,
          intentId: `promote-deleted-pre-${target.id}`,
          expectedRuntimeId: runtimeId,
        }),
      ).rejects.toMatchObject({ code: 'computer_wait_already_started' })

      expect(
        (await listPendingUserMessages(owner, sessionId)).some((e) => e.id === target.id),
      ).toBeFalse()
      const wait = await computerWaits().findOne({ messageId: target.id })

      expect(wait?.status).toBe('failed')
      expect(wait?.terminalReason).toBe('promotion_conflict')
    } finally {
      sessionSpy.mockRestore()
      replaceSpy.mockRestore()
    }
  })

  test('restoreLost drops repaired entry if deadline passes while writing Redis', async () => {
    const item = sendOf('Expira durante escrita no Redis')
    const now = new Date()
    const wait = await acceptComputerWait(
      {
        teamId,
        sessionId,
        ownerUserId: owner,
        actorUserId: owner,
        intentId: `sweep-expire-${item.id}`,
        runtimeId,
        item,
        queueSequence: await nextQueueSequence(owner, sessionId),
      },
      now,
    )

    await computerWaits().updateOne(
      { _id: wait._id },
      { $set: { expiresAt: new Date(now.getTime() + 60_000) } },
    )
    const origEnqueue = pendingMessages.enqueuePendingUserMessage
    const realNow = Date.now.bind(Date)
    let written = false
    let clock: { mockRestore: () => void } | undefined
    const spy = spyOn(pendingMessages, 'enqueuePendingUserMessage').mockImplementation(
      async (...args) => {
        if (clock || args[2]?.id !== item.id) return await origEnqueue(...args)
        // The write starts in time and the clock passes the deadline before it returns.
        written = await origEnqueue(...args)
        clock = spyOn(Date, 'now').mockImplementation(() => realNow() + 61_000)

        return written
      },
    )

    try {
      await sweepComputerWaits(now)
      expect(written).toBeTrue()
      expect(
        (await listPendingUserMessages(owner, sessionId)).some((e) => e.id === item.id),
      ).toBeFalse()
    } finally {
      clock?.mockRestore()
      spy.mockRestore()
    }
  })

  test('same-intent retry returns receipt instead of busy after delivery clears Redis', async () => {
    const item = sendOf('Ja entregue antes do clear de promotionPending')
    const wait = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: `dispatched-pending-${item.id}`,
      runtimeId,
      item,
      queueSequence: await nextQueueSequence(owner, sessionId),
      promoted: true,
    })

    await computerWaits().updateOne({ _id: wait._id }, { $set: { status: 'dispatched' } })
    const res = await promoteQueuedSend({
      conversation: await conversation(),
      userId: owner,
      messageId: item.id,
      intentId: wait.intentId,
      expectedRuntimeId: runtimeId,
    })

    expect(res.waitId).toBe(wait._id)
    expect(res.status).toBe('queued')
  })

  test('abandoned promotion frees its queueSequence so another message moved into that slot promotes cleanly', async () => {
    const a = {
      ...sendOf('Primeira'),
      queueSequence: await nextQueueSequence(owner, sessionId),
    }
    const b = {
      ...sendOf('Segunda que abandona'),
      queueSequence: await nextQueueSequence(owner, sessionId),
    }

    await enqueuePendingUserMessage(owner, sessionId, a)
    await enqueuePendingUserMessage(owner, sessionId, b)
    const origReplace = pendingReplace.replacePendingEntry
    let mutated = false
    const spy = spyOn(pendingReplace, 'replacePendingEntry').mockImplementation(async (...args) => {
      if (!mutated) {
        mutated = true
        await origReplace(owner, sessionId, b, { ...b, offlineSince: '2026-12-16T00:00:00.000Z' })
      }

      return await origReplace(...args)
    })

    try {
      await expect(
        promoteQueuedSend({
          conversation: await conversation(),
          userId: owner,
          messageId: b.id,
          intentId: `abandon-slot-${b.id}`,
          expectedRuntimeId: runtimeId,
        }),
      ).rejects.toMatchObject({ code: 'computer_wait_already_started' })
    } finally {
      spy.mockRestore()
    }

    // Move `a` into `b`'s freed slot and promote `a`.
    await reorderOwnQueued({ userId: owner, sessionId }, owner, [b.id, a.id])
    const promotedA = await promoteQueuedSend({
      conversation: await conversation(),
      userId: owner,
      messageId: a.id,
      intentId: `promote-reused-slot-${a.id}`,
      expectedRuntimeId: runtimeId,
    })

    expect((await findComputerWait(promotedA.waitId))?.queueSequence).toBe(b.queueSequence)
  })

  test('dragging unsequenced entries via mexerica-queue keeps moved send ahead of barrier', async () => {
    const a = { ...sendOf('Antiga sem seq'), receivedAt: '2026-12-16T01:00:00.000Z' }
    const b = { ...sendOf('Nova sem seq'), receivedAt: '2026-12-16T01:05:00.000Z' }

    delete a.queueSequence
    delete b.queueSequence
    await enqueuePendingUserMessage(owner, sessionId, a)
    await enqueuePendingUserMessage(owner, sessionId, b)

    await reorderOwnQueued({ userId: owner, sessionId }, owner, [b.id, a.id])
    await promoteQueuedSend({
      conversation: await conversation(),
      userId: owner,
      messageId: b.id,
      intentId: `promote-unseq-${b.id}`,
      expectedRuntimeId: runtimeId,
    })
    const queue = await listPendingUserMessages(owner, sessionId)
    const withoutB = queue.filter((e) => e.id !== b.id)

    expect(queue.map((e) => e.id)).toEqual([b.id, a.id])
    expect(await beforeMissingComputerWait(owner, sessionId, withoutB)).toEqual([])
  })

  test('delayed sweep repairs a stalled legacy unsequenced promotion intact in Redis', async () => {
    const legacy = sendOf('Promocao legada sem seq')

    delete legacy.queueSequence
    await enqueuePendingUserMessage(owner, sessionId, legacy)

    // Simulate promotion having committed Mongo (`promotionPending: true`) and stalled before Redis swap.
    const wait = await acceptComputerWait(
      {
        teamId,
        sessionId,
        ownerUserId: owner,
        actorUserId: owner,
        intentId: `stalled-legacy-repair-${legacy.id}`,
        runtimeId,
        item: legacy,
        queueSequence: await nextQueueSequence(owner, sessionId),
        promoted: true,
      },
      new Date(),
    )

    await sweepComputerWaits(new Date(wait.acceptedAt.getTime() + 11_000))
    const repaired = await findComputerWait(wait._id)
    const queue = await listPendingUserMessages(owner, sessionId)

    expect(repaired?.promotionPending).toBeUndefined()
    expect(queue.find((e) => e.id === legacy.id)?.computerWait?.waitId).toBe(wait._id)
    expect(queue.find((e) => e.id === legacy.id)?.queueSequence).toBe(wait.queueSequence)
  })

  test('sweep elapsed before restoreLost never leaves an expired entry queued in Redis', async () => {
    const overdue = await hold(sendOf('Expirada antes'))
    const borderline = await hold(sendOf('No limite'))
    const now = new Date()

    await computerWaits().updateOne(
      { _id: overdue._id },
      { $set: { expiresAt: new Date(now.getTime() - 1_000) } },
    )
    await computerWaits().updateOne(
      { _id: borderline._id },
      { $set: { expiresAt: new Date(now.getTime() + 40) } },
    )
    await clearPendingUserMessages(owner, sessionId)
    const origRemove = pendingMessages.removePendingUserMessage
    const spy = spyOn(pendingMessages, 'removePendingUserMessage').mockImplementation(
      async (...args) => {
        if (args[3] === overdue._id) {
          await new Promise((resolve) => setTimeout(resolve, 60))
        }

        return await origRemove(...args)
      },
    )

    try {
      await sweepComputerWaits(now)
    } finally {
      spy.mockRestore()
    }

    expect(await queuedIds()).not.toContain(borderline.messageId)
  })

  test('expiry of a stalled promotion never deletes a reordered ordinary entry in Redis', async () => {
    const first = {
      ...sendOf('Primeira'),
      queueSequence: await nextQueueSequence(owner, sessionId),
    }
    const targetSeq = await nextQueueSequence(owner, sessionId)
    const target = {
      ...sendOf('Reordenada antes de expirar'),
      queueSequence: targetSeq,
    }

    await enqueuePendingUserMessage(owner, sessionId, first)
    await enqueuePendingUserMessage(owner, sessionId, target)
    // User reorders `target` ahead of `first` while an overlapping promotion commits the stale snapshot and stalls.
    await reorderOwnQueued({ userId: owner, sessionId }, owner, [target.id, first.id])
    const wait = await acceptComputerWait(
      {
        teamId,
        sessionId,
        ownerUserId: owner,
        actorUserId: owner,
        intentId: `stalled-reordered-${target.id}`,
        runtimeId,
        item: target,
        queueSequence: targetSeq,
        promoted: true,
      },
      new Date(),
    )

    await computerWaits().updateOne(
      { _id: wait._id },
      { $set: { expiresAt: new Date(Date.now() - 1_000) } },
    )
    await sweepComputerWaits(new Date())

    expect(await queuedIds()).toEqual([target.id, first.id])
  })

  test('same-intent retry while dispatch clears Redis returns queued instead of busy', async () => {
    const seq = await nextQueueSequence(owner, sessionId)
    const target = {
      ...sendOf('Dispara durante retry'),
      queueSequence: seq,
    }
    const wait = await acceptComputerWait(
      {
        teamId,
        sessionId,
        ownerUserId: owner,
        actorUserId: owner,
        intentId: `dispatch-race-${target.id}`,
        runtimeId,
        item: target,
        queueSequence: seq,
        promoted: true,
      },
      new Date(),
    )
    let calls = 0
    const origList = pendingQueue.listPendingUserMessages
    const listSpy = spyOn(pendingQueue, 'listPendingUserMessages').mockImplementation(
      async (...args) => {
        await computerWaits().updateOne(
          { _id: wait._id },
          { $set: { status: 'dispatched' }, $unset: { promotionPending: '' } },
        )

        return await origList(...args)
      },
    )
    const origFindOne = Reflect.get(Collection.prototype, 'findOne') as (
      this: Collection,
      filter: Record<string, unknown>,
      options?: unknown,
    ) => Promise<unknown>
    const timers = spyOn(Collection.prototype, 'findOne').mockImplementation(function (
      this: Collection,
      filter: Record<string, unknown>,
      options?: unknown,
    ) {
      if (
        this.collectionName === 'mexerica_computer_waits' &&
        'intentId' in filter &&
        calls++ < 26
      ) {
        return Promise.resolve({ ...wait, status: 'waiting', promotionPending: true })
      }

      return origFindOne.call(this, filter, options)
    } as never)

    try {
      const reply = await promoteQueuedSend({
        conversation: await conversation(),
        userId: owner,
        messageId: target.id,
        intentId: wait.intentId,
        expectedRuntimeId: runtimeId,
      })

      expect(reply).toMatchObject({ status: 'queued', waitId: wait._id, messageId: target.id })
    } finally {
      timers.mockRestore()
      listSpy.mockRestore()
    }
  })

  test('equal-millisecond unsequenced entry ahead of a present held barrier still runs first', async () => {
    const sameMs = '2026-12-16T02:00:00.000Z'
    const earlyUnseq = { ...sendOf('Anterior no mesmo ms'), receivedAt: sameMs }
    const lateUnseq = { ...sendOf('Posterior no mesmo ms'), receivedAt: sameMs }

    delete earlyUnseq.queueSequence
    delete lateUnseq.queueSequence
    await enqueuePendingUserMessage(owner, sessionId, earlyUnseq)
    const held = await hold({ ...sendOf('Retida'), receivedAt: sameMs })

    await enqueuePendingUserMessage(owner, sessionId, lateUnseq)
    const queue = await listPendingUserMessages(owner, sessionId)

    expect(queue.map((e) => e.id)).toEqual([earlyUnseq.id, held.messageId, lateUnseq.id])
    expect(
      (await beforeMissingComputerWait(owner, sessionId, queue)).map((entry) => entry.id),
    ).toEqual([earlyUnseq.id, held.messageId])
  })

  test('equal-receivedAt unsequenced swap is not overwritten by a stalled promotion', async () => {
    const earlierWait = await hold({
      ...sendOf('Retida anterior'),
      receivedAt: '2026-12-16T02:59:00.000Z',
    })
    const sameMs = '2026-12-16T03:00:00.000Z'
    const a = { ...sendOf('Primeira sem seq'), receivedAt: sameMs }
    const b = { ...sendOf('Segunda sem seq'), receivedAt: sameMs }

    delete a.queueSequence
    delete b.queueSequence
    await enqueuePendingUserMessage(owner, sessionId, a)
    await enqueuePendingUserMessage(owner, sessionId, b)

    const wait = await acceptComputerWait(
      {
        teamId,
        sessionId,
        ownerUserId: owner,
        actorUserId: owner,
        intentId: `stalled-equal-ms-${b.id}`,
        runtimeId,
        item: b,
        queueSequence: await nextQueueSequence(owner, sessionId),
        promoted: true,
      },
      new Date(),
    )

    // User swaps equal-timestamp unsequenced entries behind earlierWait via reorderPendingUserMessages.
    expect(await reorderPendingUserMessages(owner, sessionId, [b.id, a.id])).toBe(true)
    await sweepComputerWaits(new Date(wait.acceptedAt.getTime() + 11_000))

    const queue = await listPendingUserMessages(owner, sessionId)

    expect(queue.map((e) => e.id)).toEqual([earlierWait.messageId, b.id, a.id])
    expect(queue.find((e) => e.id === b.id)?.computerWait).toBeUndefined()
    expect((await findComputerWait(wait._id))?.terminalReason).toBe('promotion_conflict')
  })

  test('restoreLost drops repaired entry when the post-write Mongo read crosses the deadline', async () => {
    const now = new Date()
    const wait = await hold(sendOf('Expira durante leitura final'))

    await computerWaits().updateOne(
      { _id: wait._id },
      { $set: { expiresAt: new Date(now.getTime() + 40) } },
    )
    await clearPendingUserMessages(owner, sessionId)

    const origFindOne = Reflect.get(Collection.prototype, 'findOne') as (
      this: Collection,
      filter: Record<string, unknown>,
      options?: unknown,
    ) => Promise<unknown>
    let reads = 0
    const spy = spyOn(Collection.prototype, 'findOne').mockImplementation(async function (
      this: Collection,
      filter: Record<string, unknown>,
      options?: unknown,
    ) {
      if (
        this.collectionName === 'mexerica_computer_waits' &&
        filter._id === wait._id &&
        ++reads === 3
      ) {
        await new Promise((resolve) => setTimeout(resolve, 60))
      }

      return await origFindOne.call(this, filter, options)
    } as never)

    try {
      await sweepComputerWaits(now)
    } finally {
      spy.mockRestore()
    }

    expect(await queuedIds()).not.toContain(wait.messageId)
  })

  test('expired stalled promotion never suppresses the reordered ordinary copy on launch', async () => {
    const first = {
      ...sendOf('Primeira'),
      queueSequence: await nextQueueSequence(owner, sessionId),
    }
    const targetSeq = await nextQueueSequence(owner, sessionId)
    const target = { ...sendOf('Segunda movida'), queueSequence: targetSeq }

    await enqueuePendingUserMessage(owner, sessionId, first)
    await enqueuePendingUserMessage(owner, sessionId, target)
    await reorderOwnQueued({ userId: owner, sessionId }, owner, [target.id, first.id])
    const wait = await acceptComputerWait(
      {
        teamId,
        sessionId,
        ownerUserId: owner,
        actorUserId: owner,
        intentId: `stalled-launch-${target.id}`,
        runtimeId,
        item: target,
        queueSequence: targetSeq,
        promoted: true,
      },
      new Date(),
    )

    await computerWaits().updateOne(
      { _id: wait._id },
      { $set: { expiresAt: new Date(Date.now() - 1_000) } },
    )
    await sweepComputerWaits(new Date())

    expect(await heldMessageExists(teamId, sessionId, target.id)).toBe(false)
    expect(await queuedIds()).toEqual([target.id, first.id])
  })

  test('resolvePriorPromotion throws notWaiting when cancellation lands after Redis hit', async () => {
    const seq = await nextQueueSequence(owner, sessionId)
    const target = { ...sendOf('Cancela no hit do Redis'), queueSequence: seq }
    const wait = await acceptComputerWait(
      {
        teamId,
        sessionId,
        ownerUserId: owner,
        actorUserId: owner,
        intentId: `cancel-redis-hit-${target.id}`,
        runtimeId,
        item: target,
        queueSequence: seq,
        promoted: true,
      },
      new Date(),
    )

    await enqueuePendingUserMessage(owner, sessionId, stampComputerWait(target, wait))
    const origUpdate = Reflect.get(Collection.prototype, 'findOneAndUpdate') as (
      this: Collection,
      filter: Record<string, unknown>,
      update: Record<string, unknown>,
      options?: unknown,
    ) => Promise<unknown>
    let tripped = false
    const spy = spyOn(Collection.prototype, 'findOneAndUpdate').mockImplementation(async function (
      this: Collection,
      filter: Record<string, unknown>,
      update: Record<string, unknown>,
      options?: unknown,
    ) {
      if (
        !tripped &&
        this.collectionName === 'mexerica_computer_waits' &&
        filter._id === wait._id &&
        filter.status === 'waiting' &&
        '$unset' in update
      ) {
        tripped = true
        await origUpdate.call(
          this,
          { _id: wait._id, status: 'waiting' },
          { $set: { status: 'cancelled', terminalReason: 'sender_cancelled' } },
          options,
        )
      }

      return await origUpdate.call(this, filter, update, options)
    } as never)

    try {
      await expect(
        promoteQueuedSend({
          conversation: await conversation(),
          userId: owner,
          messageId: target.id,
          intentId: wait.intentId,
          expectedRuntimeId: runtimeId,
        }),
      ).rejects.toMatchObject({ code: 'not_found' })
    } finally {
      spy.mockRestore()
    }
  })

  test('repaired held wait stays ahead of a newer unsequenced agent.thread entry and blocks it', async () => {
    const heldTime = '2026-12-16T04:00:00.000Z'
    const threadTime = '2026-12-16T04:00:01.000Z'
    const wait = await hold({ ...sendOf('Retida antes'), receivedAt: heldTime })
    const threadMsg: PendingUserMessage = {
      id: `thread-${new ObjectId().toHexString()}`,
      source: 'agent.thread',
      renderedText: 'Resposta de subagent depois',
      receivedAt: threadTime,
    }

    await clearPendingUserMessages(owner, sessionId)
    await enqueuePendingUserMessage(owner, sessionId, threadMsg)
    await sweepComputerWaits(new Date())

    expect(await queuedIds()).toEqual([wait.messageId, threadMsg.id])
    // Even if Redis temporarily holds `[threadMsg, held]`, newer timestamp stays blocked behind held.
    await clearPendingUserMessages(owner, sessionId)
    await enqueuePendingUserMessage(owner, sessionId, threadMsg)
    await enqueuePendingUserMessage(owner, sessionId, stampComputerWait(wait.item!, wait))
    const reorderedInRedis = await listPendingUserMessages(owner, sessionId)

    expect(
      (await beforeMissingComputerWait(owner, sessionId, reorderedInRedis)).map((e) => e.id),
    ).toEqual([wait.messageId])
  })

  test('same-intent hold replay losing to cancellation never leaves a cancelled reference in Redis', async () => {
    const newSession = `replay-cancel-${new ObjectId().toHexString()}`
    const msg = {
      id: `replay-${new ObjectId().toHexString()}`,
      role: 'user',
      parts: [{ type: 'text', text: 'Replay vs cancel' }],
    } as UIMessage
    const request = {
      teamId,
      body: {
        id: newSession,
        messages: [msg],
        runtimeId,
        computerWait: { intentId: `i-replay-${newSession}` },
      },
      conversation: null,
      runOwnerUserId: owner,
      userId: owner,
      streamId: 'stream-replay',
      readOnlyResume: false,
      clientView: [msg],
      context: { locale: 'pt-BR', localTools: false, signedIn: true as const },
      credentialAccess: undefined,
    }
    const first = await admitComputerWait(request.body.computerWait.intentId, request)
    const conv = await getConversationBySessionId(newSession)
    const origEnqueue = pendingMessages.enqueuePendingUserMessage
    let intercepted = false
    const spy = spyOn(pendingMessages, 'enqueuePendingUserMessage').mockImplementation(
      async (...args) => {
        if (!intercepted && args[1] === newSession && args[2].id === msg.id) {
          intercepted = true
          await cancelComputerWait(first.waitId, owner)
        }

        return await origEnqueue(...args)
      },
    )

    try {
      await admitComputerWait(request.body.computerWait.intentId, {
        ...request,
        conversation: conv,
      })
    } finally {
      spy.mockRestore()
    }

    expect(await listPendingUserMessages(owner, newSession)).toEqual([])
    await clearPendingUserMessages(owner, newSession)
  })

  test('equal-timestamp reorder cleanup never destroys a promotion just stamped by sweep', async () => {
    await hold(sendOf('Barreira'))
    const stamp = '2026-12-16T04:10:00.000Z'
    const a = sendOf('Igual A', { receivedAt: stamp })
    const b = sendOf('Igual B', { receivedAt: stamp })

    await enqueuePendingUserMessage(owner, sessionId, a)
    await enqueuePendingUserMessage(owner, sessionId, b)

    const waitA = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: `i-eq-${a.id}`,
      runtimeId,
      item: a,
      queueSequence: await nextQueueSequence(owner, sessionId, teamId),
      promoted: true,
    })

    // Simulate sweeper claiming + stamping before reorder cleanup attempts to fail waitA.
    await sweepComputerWaits(new Date(Date.now() + 15_000))
    await abandonReorderedPromotions(owner, sessionId, new Map([[a.id, 1]]))

    const persisted = await findComputerWait(waitA._id)
    const queue = await listPendingUserMessages(owner, sessionId)

    expect(persisted?.status).toBe('waiting')
    expect(persisted?.item?.id).toBe(a.id)
    expect(queue.find((entry) => entry.id === a.id)?.computerWait?.waitId).toBe(waitA._id)
  })

  test('abandoning a reordered stalled promotion prevents sweep from replacing the ordinary entry', async () => {
    const stamp = '2026-12-16T04:11:00.000Z'
    const a = sendOf('Swap A', { receivedAt: stamp })

    await enqueuePendingUserMessage(owner, sessionId, a)
    const waitA = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: `i-abandon-${a.id}`,
      runtimeId,
      item: a,
      queueSequence: await nextQueueSequence(owner, sessionId, teamId),
      promoted: true,
    })

    expect(await abandonPromotion(waitA)).toBe(true)
    await sweepComputerWaits(new Date(Date.now() + 15_000))

    const persisted = await findComputerWait(waitA._id)
    const queue = await listPendingUserMessages(owner, sessionId)

    expect(persisted?.status).toBe('failed')
    expect(persisted?.terminalReason).toBe('promotion_conflict')
    expect(queue.map((entry) => entry.id)).toEqual([a.id])
    expect(queue[0]?.computerWait).toBeUndefined()
    expect(queue[0]?.renderedText).toBe('Swap A')
  })

  test('expired stalled pre-swap promotion does not block taking back the ordinary queued entry', async () => {
    const target = sendOf('Recuperar envio comum')

    await enqueuePendingUserMessage(owner, sessionId, target)
    const wait = await acceptComputerWait(
      {
        teamId,
        sessionId,
        ownerUserId: owner,
        actorUserId: owner,
        intentId: `i-stalled-exp-${target.id}`,
        runtimeId,
        item: target,
        queueSequence: await nextQueueSequence(owner, sessionId, teamId),
        promoted: true,
      },
      new Date(Date.now() - 25 * 60 * 60_000),
    )

    await sweepComputerWaits(new Date())

    const conv = await conversation()

    expect(await cancelQueuedComputerWait(conv, owner, target.id)).toBe(false)
    const taken = await takeOwnQueued(conv, owner, target.id)

    expect(taken.renderedText).toBe('Recuperar envio comum')
    expect((await findComputerWait(wait._id))?.status).toBe('expired')
  })

  test('abandonPromotion losing a race right after sweeper stamp restores ordinary entry cleanly', async () => {
    const stamp = '2026-12-16T04:12:00.000Z'
    const target = sendOf('Restaurar apos stamp', { receivedAt: stamp })

    await enqueuePendingUserMessage(owner, sessionId, target)
    const wait = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: `i-restore-ord-${target.id}`,
      runtimeId,
      item: target,
      queueSequence: await nextQueueSequence(owner, sessionId, teamId),
      promoted: true,
    })

    // Stamp Redis first while promotionPending is still true, then abandonPromotion loses to reorder.
    await pendingReplace.replacePendingEntry(
      owner,
      sessionId,
      target,
      stampComputerWait(target, wait),
    )
    expect(await abandonPromotion(wait)).toBe(true)

    const queue = await listPendingUserMessages(owner, sessionId)

    expect(queue.map((e) => e.id)).toEqual([target.id])
    expect(queue[0]?.computerWait).toBeUndefined()
    expect(queue[0]?.renderedText).toBe('Restaurar apos stamp')
  })

  test('DELETE still takes back ordinary entry when promotion_conflict closes wait right before cancel', async () => {
    const target = sendOf('Cancelamento apos conflito')

    await enqueuePendingUserMessage(owner, sessionId, target)
    const wait = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: `i-cancel-conflict-${target.id}`,
      runtimeId,
      item: target,
      queueSequence: await nextQueueSequence(owner, sessionId, teamId),
      promoted: true,
    })
    const origFindOne = Object.getOwnPropertyDescriptor(Collection.prototype, 'findOneAndUpdate')
      ?.value as (
      this: Collection,
      filter: unknown,
      update: unknown,
      options?: unknown,
    ) => Promise<unknown>
    let tripped = false
    const spy = spyOn(Collection.prototype, 'findOneAndUpdate').mockImplementation(async function (
      this: Collection,
      filter: Record<string, unknown>,
      update: Record<string, unknown>,
      options?: unknown,
    ) {
      if (
        !tripped &&
        this.collectionName === 'mexerica_computer_waits' &&
        filter._id === wait._id &&
        '$set' in update &&
        (update.$set as Record<string, unknown>).status === 'cancelled'
      ) {
        tripped = true
        await abandonPromotion(wait)
      }

      return await (options === undefined
        ? origFindOne.call(this, filter, update)
        : origFindOne.call(this, filter, update, options))
    } as never)

    try {
      const conv = await conversation()

      expect(await cancelQueuedComputerWait(conv, owner, target.id)).toBe(false)
      const taken = await takeOwnQueued(conv, owner, target.id)

      expect(taken.renderedText).toBe('Cancelamento apos conflito')
    } finally {
      spy.mockRestore()
    }
  })

  test('equal-timestamp reorder blocks sweeper from clearing promotionPending mid-swap', async () => {
    const barrier = await hold(sendOf('Barreira fixa'))
    const stamp = '2026-12-16T04:15:00.000Z'
    const a = sendOf('Igual swap A', { receivedAt: stamp })
    const b = sendOf('Igual swap B', { receivedAt: stamp })

    await enqueuePendingUserMessage(owner, sessionId, a)
    await enqueuePendingUserMessage(owner, sessionId, b)
    const waitA = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: `i-eq-fence-${a.id}`,
      runtimeId,
      item: a,
      queueSequence: await nextQueueSequence(owner, sessionId, teamId),
      promoted: true,
    })

    const origAbandon = Object.getOwnPropertyDescriptor(
      promotionGuards,
      'abandonReorderedPromotions',
    )
    let swept = false
    const spyAbandon = spyOn(promotionGuards, 'abandonReorderedPromotions').mockImplementation(
      async (...args) => {
        if (!swept) {
          swept = true
          await sweepComputerWaits(new Date(Date.now() + 15_000))
        }

        return await (origAbandon!.value as (...a: unknown[]) => Promise<void>)(...args)
      },
    )

    try {
      expect(await reorderPendingUserMessages(owner, sessionId, [b.id, a.id])).toBe(true)
    } finally {
      spyAbandon.mockRestore()
    }

    const queue = await listPendingUserMessages(owner, sessionId)

    expect(queue.map((e) => e.id)).toEqual([barrier.messageId, b.id, a.id])
    expect(queue.find((e) => e.id === a.id)?.computerWait).toBeUndefined()
    expect((await findComputerWait(waitA._id))?.terminalReason).toBe('promotion_conflict')
  })

  test('takeOwnQueued waits through abandonment gap when Redis still shows stamped entry', async () => {
    const target = sendOf('Recuperar apos stamp transitorio')

    await enqueuePendingUserMessage(owner, sessionId, target)
    const wait = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: `i-take-gap-${target.id}`,
      runtimeId,
      item: target,
      queueSequence: await nextQueueSequence(owner, sessionId, teamId),
      promoted: true,
    })
    const stamped = stampComputerWait(target, wait)

    await pendingReplace.replacePendingEntry(owner, sessionId, target, stamped)
    await computerWaits().updateOne(
      { _id: wait._id },
      {
        $set: { status: 'failed', terminalReason: 'promotion_conflict' },
        $unset: { promotionPending: '' },
      },
    )
    const timer = setTimeout(() => {
      void pendingReplace.replacePendingEntry(owner, sessionId, stamped, target)
    }, 35)

    try {
      const taken = await takeOwnQueued(await conversation(), owner, target.id)

      expect(taken.renderedText).toBe('Recuperar apos stamp transitorio')
    } finally {
      clearTimeout(timer)
    }
  })

  test('unlocking a losing reorder fence preserves a concurrent winning reorder fence', async () => {
    const target = sendOf('Duas cercas')

    await enqueuePendingUserMessage(owner, sessionId, target)
    const wait = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: `i-multi-fence-${target.id}`,
      runtimeId,
      item: target,
      queueSequence: await nextQueueSequence(owner, sessionId, teamId),
      promoted: true,
    })
    const op1 = await promotionGuards.lockReorderedPromotions(owner, sessionId, [target.id])
    const op2 = await promotionGuards.lockReorderedPromotions(owner, sessionId, [target.id])

    expect(op1).toBeTruthy()
    expect(op2).toBeTruthy()
    await promotionGuards.unlockReorderedPromotions(owner, sessionId, [target.id], op2)

    const current = await findComputerWait(wait._id)

    expect(promotionGuards.reorderFenced(current!)).toBe(true)
    await sweepComputerWaits(new Date(Date.now() + 15_000))
    expect((await findComputerWait(wait._id))?.promotionPending).toBe(true)

    await promotionGuards.unlockReorderedPromotions(owner, sessionId, [target.id], op1)
    expect(promotionGuards.reorderFenced((await findComputerWait(wait._id))!)).toBe(false)
  })

  test('rollbackRepaired restores ordinary copy when aborted reorder unlocks just before reread', async () => {
    const target = sendOf('Rollback apos desbloqueio')

    await enqueuePendingUserMessage(owner, sessionId, target)
    const wait = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: `i-rollback-unlock-${target.id}`,
      runtimeId,
      item: target,
      queueSequence: await nextQueueSequence(owner, sessionId, teamId),
      promoted: true,
    })
    const ref = stampComputerWait(target, wait)

    await pendingReplace.replacePendingEntry(owner, sessionId, target, ref)
    await promotionGuards.rollbackRepaired(wait, ref, target, new Date())

    const queue = await listPendingUserMessages(owner, sessionId)

    expect(queue.find((e) => e.id === target.id)?.computerWait).toBeUndefined()
    expect(queue.find((e) => e.id === target.id)?.renderedText).toBe('Rollback apos desbloqueio')
  })

  test('equal-timestamp reorder fence blocks resolvePriorPromotion until unlocked or abandoned', async () => {
    await hold(sendOf('Barreira fence resolve'))
    const stamp = '2026-12-16T06:00:00.000Z'
    const a = sendOf('Igual resolve A', { receivedAt: stamp })
    const b = sendOf('Igual resolve B', { receivedAt: stamp })

    await enqueuePendingUserMessage(owner, sessionId, a)
    await enqueuePendingUserMessage(owner, sessionId, b)
    const waitA = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: `i-fence-resolve-${a.id}`,
      runtimeId,
      item: a,
      queueSequence: await nextQueueSequence(owner, sessionId, teamId),
      promoted: true,
    })
    const stamped = stampComputerWait(a, waitA)

    await pendingReplace.replacePendingEntry(owner, sessionId, a, stamped)
    const op = await promotionGuards.lockReorderedPromotions(owner, sessionId, [a.id])

    expect(op).toBeTruthy()
    const unlockTimer = setTimeout(() => {
      void promotionGuards.unlockReorderedPromotions(owner, sessionId, [a.id], op)
    }, 60)

    try {
      const r = await promotionGuards.resolvePriorPromotion({
        teamId,
        sessionId,
        owner,
        userId: owner,
        messageId: a.id,
        intentId: waitA.intentId,
      })

      expect(r?.waitId).toBe(waitA._id)
      expect((await findComputerWait(waitA._id))?.promotionPending).toBeUndefined()
    } finally {
      clearTimeout(unlockTimer)
    }
  })

  test('rollbackRepaired keeps finalized wait entry when promoter cleared promotionPending first', async () => {
    const target = sendOf('Promocao ja finalizada')

    await enqueuePendingUserMessage(owner, sessionId, target)
    const wait = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: `i-finalized-${target.id}`,
      runtimeId,
      item: target,
      queueSequence: await nextQueueSequence(owner, sessionId, teamId),
      promoted: true,
    })
    const ref = stampComputerWait(target, wait)

    await pendingReplace.replacePendingEntry(owner, sessionId, target, ref)
    await computerWaits().updateOne({ _id: wait._id }, { $unset: { promotionPending: '' } })

    await promotionGuards.rollbackRepaired(wait, ref, target, new Date())
    const queue = await listPendingUserMessages(owner, sessionId)

    expect(queue.find((e) => e.id === target.id)?.computerWait?.waitId).toBe(wait._id)
  })

  test('queuedComputerWaitInput restores ordinary copy during promotion_conflict post-close gap', async () => {
    const target = sendOf('Preservar durante conflito de promocao')

    await enqueuePendingUserMessage(owner, sessionId, target)
    const wait = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: `i-conflict-gap-${target.id}`,
      runtimeId,
      item: target,
      queueSequence: await nextQueueSequence(owner, sessionId, teamId),
      promoted: true,
    })
    const stamped = stampComputerWait(target, wait)

    await pendingReplace.replacePendingEntry(owner, sessionId, target, stamped)
    await computerWaits().updateOne(
      { _id: wait._id },
      {
        $set: { status: 'failed', terminalReason: 'promotion_conflict' },
        $unset: { promotionPending: '' },
      },
    )

    await expect(
      queuedComputerWaitInput(stamped, { teamId, sessionId, runtimeId, userId: owner }, owner),
    ).rejects.toThrow(/longer waits/)

    expect(await takePendingUserMessages(owner, sessionId, [stamped])).toEqual([])
    const taken = await takeOwnQueued(await conversation(), owner, target.id)

    expect(taken.renderedText).toBe('Preservar durante conflito de promocao')
  })

  test('equal-timestamp reorder right before acceptComputerWait prevents stale promoteQueuedSend stamp', async () => {
    const stamp = '2026-12-16T06:40:00.000Z'
    const a = sendOf('Promocao corrida A', { receivedAt: stamp })
    const b = sendOf('Promocao corrida B', { receivedAt: stamp })

    await enqueuePendingUserMessage(owner, sessionId, a)
    await enqueuePendingUserMessage(owner, sessionId, b)

    const origInsert = Object.getOwnPropertyDescriptor(Collection.prototype, 'insertOne')
      ?.value as (this: Collection, doc: unknown, options?: unknown) => Promise<unknown>
    let reordered = false
    const spyInsert = spyOn(Collection.prototype, 'insertOne').mockImplementation(async function (
      this: Collection,
      doc: unknown,
      options?: unknown,
    ) {
      if (!reordered && this.collectionName === 'mexerica_computer_waits') {
        reordered = true
        await reorderPendingUserMessages(owner, sessionId, [b.id, a.id])
      }

      return await origInsert.call(this, doc, options)
    } as never)

    try {
      await expect(
        promoteQueuedSend({
          conversation: await conversation(),
          userId: owner,
          messageId: a.id,
          intentId: `i-promo-epoch-${a.id}`,
        }),
      ).rejects.toThrow(/already started/i)
    } finally {
      spyInsert.mockRestore()
    }

    const queue = await listPendingUserMessages(owner, sessionId)

    expect(queue.map((e) => e.id)).toEqual([b.id, a.id])
    expect(queue.find((e) => e.id === a.id)?.computerWait).toBeUndefined()
  })

  test('rollbackRepaired fences resolvePriorPromotion until stamp revert finishes', async () => {
    const target = sendOf('Rollback cerca resolvePriorPromotion')

    await enqueuePendingUserMessage(owner, sessionId, target)
    const wait = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: `i-rb-fence-${target.id}`,
      runtimeId,
      item: target,
      queueSequence: await nextQueueSequence(owner, sessionId, teamId),
      promoted: true,
    })
    const ref = stampComputerWait(target, wait)

    await pendingReplace.replacePendingEntry(owner, sessionId, target, ref)
    const origRevert = pendingReplace.revertRollbackStamp
    let releaseSwap!: () => void
    const swapEntered = new Promise<void>((resolveEntered) => {
      const swapGate = new Promise<void>((r) => {
        releaseSwap = r
      })
      const spy = spyOn(pendingReplace, 'revertRollbackStamp').mockImplementation(
        async (...args) => {
          resolveEntered()
          await swapGate
          spy.mockRestore()

          return await origRevert(...args)
        },
      )
    })

    const rollbackDone = promotionGuards.rollbackRepaired(wait, ref, target, new Date())

    await swapEntered
    const resolvedPromise = promotionGuards.resolvePriorPromotion({
      teamId,
      sessionId,
      owner,
      userId: owner,
      messageId: target.id,
      intentId: wait.intentId,
    })

    await new Promise((r) => setTimeout(r, 40))
    releaseSwap()
    await rollbackDone
    await expect(resolvedPromise).rejects.toThrow(/busy/i)

    expect((await findComputerWait(wait._id))?.promotionPending).toBe(true)
    const queue = await listPendingUserMessages(owner, sessionId)

    expect(queue.find((e) => e.id === target.id)?.computerWait).toBeUndefined()
  })

  test('failed abandonPromotion swap keeps Mongo item for queuedComputerWaitInput recovery', async () => {
    const target = sendOf('Recuperar apos falha no swap do abandono')

    await enqueuePendingUserMessage(owner, sessionId, target)
    const wait = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: `i-abandon-fail-${target.id}`,
      runtimeId,
      item: target,
      queueSequence: await nextQueueSequence(owner, sessionId, teamId),
      promoted: true,
    })
    const stamped = stampComputerWait(target, wait)

    await pendingReplace.replacePendingEntry(owner, sessionId, target, stamped)
    const failOnce = spyOn(pendingReplace, 'replacePendingEntry').mockResolvedValue(false)

    try {
      expect(await promotionGuards.abandonPromotion(wait)).toBe(true)
      expect((await findComputerWait(wait._id))?.item?.id).toBe(target.id)
      await expect(
        queuedComputerWaitInput(stamped, { teamId, sessionId, runtimeId, userId: owner }, owner),
      ).rejects.toMatchObject({ code: 'computer_wait_conflict_pending' })
    } finally {
      failOnce.mockRestore()
    }

    await expect(
      queuedComputerWaitInput(stamped, { teamId, sessionId, runtimeId, userId: owner }, owner),
    ).rejects.toMatchObject({ code: 'computer_wait_closed' })

    expect((await findComputerWait(wait._id))?.item).toBeUndefined()
    const taken = await takeOwnQueued(await conversation(), owner, target.id)

    expect(taken.renderedText).toBe('Recuperar apos falha no swap do abandono')
  })

  test('sweeper refuses to stamp stale moveEpoch promotion and abandons it cleanly', async () => {
    const stamp = '2026-12-16T06:50:00.000Z'
    const a = sendOf('Sweeper epoch A', { receivedAt: stamp })
    const b = sendOf('Sweeper epoch B', { receivedAt: stamp })

    await enqueuePendingUserMessage(owner, sessionId, a)
    await enqueuePendingUserMessage(owner, sessionId, b)
    const moveEpoch = await pendingReplace.readMoveEpoch(owner, sessionId, a.id)

    expect(moveEpoch).toBe(0)
    expect(await reorderPendingUserMessages(owner, sessionId, [b.id, a.id])).toBe(true)

    const wait = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: `i-sweep-epoch-${a.id}`,
      runtimeId,
      item: a,
      queueSequence: await nextQueueSequence(owner, sessionId, teamId),
      promoted: true,
      moveEpoch: moveEpoch!,
    })

    await sweepComputerWaits(new Date(Date.now() + 15_000))

    const queue = await listPendingUserMessages(owner, sessionId)

    expect(queue.map((e) => e.id)).toEqual([b.id, a.id])
    expect(queue.find((e) => e.id === a.id)?.computerWait).toBeUndefined()
    expect((await findComputerWait(wait._id))?.terminalReason).toBe('promotion_conflict')
  })

  test('late revertRollbackStamp aborts after ackAndVerifyStamp settles the wait in Redis', async () => {
    const target = sendOf('Timeout tardio rollback')

    await enqueuePendingUserMessage(owner, sessionId, target)
    const wait = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: `i-late-rb-${target.id}`,
      runtimeId,
      item: target,
      queueSequence: await nextQueueSequence(owner, sessionId, teamId),
      promoted: true,
    })
    const ref = stampComputerWait(target, wait)

    await pendingReplace.replacePendingEntry(owner, sessionId, target, ref)
    expect(await pendingReplace.ackAndVerifyStamp(owner, sessionId, target.id, wait._id)).toBe(
      'acked',
    )
    expect(await pendingReplace.revertRollbackStamp(owner, sessionId, wait._id, ref, target)).toBe(
      false,
    )

    const queue = await listPendingUserMessages(owner, sessionId)

    expect(queue.find((e) => e.id === target.id)?.computerWait?.waitId).toBe(wait._id)
  })

  test('recoverAbandonedComputerWait recovers retained payload before holdForReattach can drop it', async () => {
    const expiredAt = new Date(Date.now() - 120_000).toISOString()
    const target = sendOf('Recuperar antes de holdForReattach', { receivedAt: expiredAt })

    await enqueuePendingUserMessage(owner, sessionId, target)
    const wait = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: `i-detached-recover-${target.id}`,
      runtimeId,
      item: target,
      queueSequence: await nextQueueSequence(owner, sessionId, teamId),
      promoted: true,
    })
    const stamped = stampComputerWait(target, wait)

    await pendingReplace.replacePendingEntry(owner, sessionId, target, stamped)
    const failOnce = spyOn(pendingReplace, 'replacePendingEntry').mockResolvedValue(false)

    try {
      expect(await promotionGuards.abandonPromotion(wait)).toBe(true)
    } finally {
      failOnce.mockRestore()
    }

    expect(await recoverAbandonedComputerWait({ teamId, sessionId, userId: owner }, stamped)).toBe(
      'recovered',
    )

    const queue = await listPendingUserMessages(owner, sessionId)

    expect(queue.find((e) => e.id === target.id)?.computerWait).toBeUndefined()
    expect(queue.find((e) => e.id === target.id)?.renderedText).toBe(
      'Recuperar antes de holdForReattach',
    )
    expect((await findComputerWait(wait._id))?.item).toBeUndefined()
  })

  test('reorderOwnQueued bumps moveEpoch on equal timestamps and abandons pre-insert/stalled promotions', async () => {
    await hold(sendOf('Barreira'))
    const sameTime = '2026-01-01T10:00:00.000Z'
    const a = sendOf('Ordem A', { receivedAt: sameTime })
    const b = sendOf('Ordem B', { receivedAt: sameTime })

    await enqueuePendingUserMessage(owner, sessionId, a)
    await enqueuePendingUserMessage(owner, sessionId, b)

    const origAccept = storeModule.acceptComputerWait
    const acceptSpy = spyOn(storeModule, 'acceptComputerWait').mockImplementationOnce(
      async (args, now, session) => {
        const reordered = await reorderOwnQueued({ userId: owner, sessionId }, owner, [b.id, a.id])

        expect(reordered).toEqual({ result: [b.id, a.id] })

        return await origAccept(args, now, session)
      },
    )

    try {
      await expect(
        promoteQueuedSend({
          conversation: await conversation(),
          userId: owner,
          messageId: a.id,
          intentId: `i-own-eq-${a.id}`,
        }),
      ).rejects.toMatchObject({ status: 409, code: 'computer_wait_already_started' })
    } finally {
      acceptSpy.mockRestore()
    }

    const waitsAfterPromote = await computerWaits().find({ teamId, messageId: a.id }).toArray()

    expect(waitsAfterPromote).toHaveLength(1)
    expect(
      waitsAfterPromote.every(
        (w) => w.status === 'failed' && w.terminalReason === 'promotion_conflict',
      ),
    ).toBe(true)
    expect(await pendingReplace.readMoveEpoch(owner, sessionId, a.id)).toBe(1)

    // Pre-existing promotionPending wait on b is abandoned when reorderOwnQueued moves b at equal timestamps.
    const staleWait = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: `i-own-stale-${b.id}`,
      runtimeId,
      item: b,
      queueSequence: await nextQueueSequence(owner, sessionId, teamId),
      promoted: true,
      moveEpoch: 1,
    })

    await reorderOwnQueued({ userId: owner, sessionId }, owner, [a.id, b.id])
    expect((await findComputerWait(staleWait._id))?.terminalReason).toBe('promotion_conflict')
    expect(await pendingReplace.readMoveEpoch(owner, sessionId, b.id)).toBe(2)
  })

  test('restoreLost abandons stalled promotionPending when copy is missing or reordered via reorderOwnQueued', async () => {
    const earliest = await hold(sendOf('Barreira sweep'))
    const sameTime = '2026-01-01T10:00:00.000Z'
    const a = sendOf('Perdida A', { receivedAt: sameTime })
    const b = sendOf('Ordem B', { receivedAt: sameTime })

    await enqueuePendingUserMessage(owner, sessionId, a)
    await enqueuePendingUserMessage(owner, sessionId, b)

    const waitMoved = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: `i-sweep-moved-${a.id}`,
      runtimeId,
      item: a,
      queueSequence: await nextQueueSequence(owner, sessionId, teamId),
      promoted: true,
      moveEpoch: 0,
    })

    // Simulate epoch bump without abandonReorderedPromotions having finished (crash right after Redis write).
    const abandonSkip = spyOn(promotionGuards, 'abandonReorderedPromotions').mockResolvedValueOnce()

    try {
      await reorderOwnQueued({ userId: owner, sessionId }, owner, [earliest.messageId, b.id, a.id])
    } finally {
      abandonSkip.mockRestore()
    }

    await sweepComputerWaits(new Date(waitMoved.acceptedAt.getTime() + 15_000))
    expect((await findComputerWait(waitMoved._id))?.terminalReason).toBe('promotion_conflict')
    expect(
      (await listPendingUserMessages(owner, sessionId)).find((e) => e.id === a.id)?.computerWait,
    ).toBeUndefined()

    // Case where the ordinary copy left Redis before promotion swapped and restoreLost sweeps >10s later.
    const gone = sendOf('Sumida')
    const waitGone = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: `i-sweep-gone-${gone.id}`,
      runtimeId,
      item: gone,
      queueSequence: await nextQueueSequence(owner, sessionId, teamId),
      promoted: true,
      moveEpoch: 0,
    })

    await sweepComputerWaits(new Date(waitGone.acceptedAt.getTime() + 15_000))
    expect((await findComputerWait(waitGone._id))?.terminalReason).toBe('promotion_conflict')
    expect((await findComputerWait(waitGone._id))?.promotionPending).toBeUndefined()
  })

  test('sweepComputerWaits marks settled:<waitId> before clearing promotionPending so late rollback aborts', async () => {
    const target = sendOf('Sweep ack settled')

    await enqueuePendingUserMessage(owner, sessionId, target)
    const wait = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: `i-sweep-ack-${target.id}`,
      runtimeId,
      item: target,
      queueSequence: await nextQueueSequence(owner, sessionId, teamId),
      promoted: true,
      moveEpoch: 0,
    })
    const ref = stampComputerWait(wait.item!, wait)
    const origClear = reorderFence.clearPromotionPendingOnce
    let rollbackRejectedBeforeClear = false
    const clearSpy = spyOn(reorderFence, 'clearPromotionPendingOnce').mockImplementationOnce(
      async (waitId, seq, clearNow) => {
        expect((await findComputerWait(waitId))?.promotionPending).toBe(true)
        rollbackRejectedBeforeClear = !(await pendingReplace.revertRollbackStamp(
          owner,
          sessionId,
          waitId,
          ref,
          target,
        ))

        return await origClear(waitId, seq, clearNow)
      },
    )

    try {
      await sweepComputerWaits(new Date(wait.acceptedAt.getTime() + 15_000))
    } finally {
      clearSpy.mockRestore()
    }

    expect(rollbackRejectedBeforeClear).toBe(true)

    const cleared = await findComputerWait(wait._id)

    expect(cleared?.status).toBe('waiting')
    expect(cleared?.promotionPending).toBeUndefined()

    const queue = await listPendingUserMessages(owner, sessionId)

    expect(queue.find((e) => e.id === target.id)?.computerWait?.waitId).toBe(wait._id)
  })

  test('detached startQueuedTurn (holdForReattach) recovers conflict and requeuePendingAtHead never overwrites restored or reordered copy', async () => {
    const first = sendOf('Detached payload A')

    await enqueuePendingUserMessage(owner, sessionId, first)
    const wait = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: `i-detached-e2e-${first.id}`,
      runtimeId,
      item: first,
      queueSequence: await nextQueueSequence(owner, sessionId, teamId),
      promoted: true,
    })
    const stamped = stampComputerWait(first, wait)

    await pendingReplace.replacePendingEntry(owner, sessionId, first, stamped)

    const stateSpy = spyOn(sessionExecutionState, 'conversationExecutionState').mockResolvedValue({
      schemaVersion: 2,
      state: 'disconnected',
      actions: { send: true },
    } as never)

    await agentConversations().updateOne(
      { sessionId },
      { $set: { claudeCodePreview: { enabled: true } as never } },
    )

    try {
      // Case 1: abandonPromotion ran with Redis swap failing; startQueuedTurn enters holdForReattach and recovers payload.
      const failSwap = spyOn(pendingReplace, 'replacePendingEntry').mockResolvedValueOnce(false)

      try {
        expect(await promotionGuards.abandonPromotion(wait)).toBe(true)
      } finally {
        failSwap.mockRestore()
      }
      await startQueuedTurn(owner, sessionId)
      const recoveredQueue = await listPendingUserMessages(owner, sessionId)

      expect(recoveredQueue.find((e) => e.id === first.id)?.computerWait).toBeUndefined()
      expect(recoveredQueue.find((e) => e.id === first.id)?.renderedText).toBe('Detached payload A')

      // Case 2: abandonPromotion restores ordinary copy & unsets Mongo item AFTER holdForReattach checks recoverAbandonedComputerWait, right before requeueTurnQueue.
      const second = sendOf('Detached race B')

      await clearPendingUserMessages(owner, sessionId)
      await enqueuePendingUserMessage(owner, sessionId, second)
      const wait2 = await acceptComputerWait({
        teamId,
        sessionId,
        ownerUserId: owner,
        actorUserId: owner,
        intentId: `i-detached-race-${second.id}`,
        runtimeId,
        item: second,
        queueSequence: await nextQueueSequence(owner, sessionId, teamId),
        promoted: true,
      })
      const stamped2 = stampComputerWait(second, wait2)

      await pendingReplace.replacePendingEntry(owner, sessionId, second, stamped2)

      const origRequeue = sessionReleased.requeueTurnQueue
      const raceSpy = spyOn(sessionReleased, 'requeueTurnQueue').mockImplementationOnce(
        async (userId, sessId, carried, queued, options) => {
          await promotionGuards.abandonPromotion(wait2)

          return await origRequeue(userId, sessId, carried, queued, options)
        },
      )

      try {
        await startQueuedTurn(owner, sessionId)
      } finally {
        raceSpy.mockRestore()
      }

      const finalQueue = await listPendingUserMessages(owner, sessionId)
      const preserved = finalQueue.find((e) => e.id === second.id)

      expect(preserved?.computerWait).toBeUndefined()
      expect(preserved?.renderedText).toBe('Detached race B')
      expect((await findComputerWait(wait2._id))?.item).toBeUndefined()

      // Case 3: ordinary queue [m1, m2] with equal timestamps is reordered via reorderOwnQueued right before requeueTurnQueue; stale holdForReattach never undoes the reorder.
      const sameTime = '2026-01-01T11:00:00.000Z'
      const m1 = sendOf('Ordinary 1', { receivedAt: sameTime })
      const m2 = sendOf('Ordinary 2', { receivedAt: sameTime })

      await clearPendingUserMessages(owner, sessionId)
      await enqueuePendingUserMessage(owner, sessionId, m1)
      await enqueuePendingUserMessage(owner, sessionId, m2)

      const origRequeue2 = sessionReleased.requeueTurnQueue
      const reorderSpy = spyOn(sessionReleased, 'requeueTurnQueue').mockImplementationOnce(
        async (userId, sessId, carried, queued, options) => {
          await reorderOwnQueued({ userId: owner, sessionId }, owner, [m2.id, m1.id])

          return await origRequeue2(userId, sessId, carried, queued, options)
        },
      )

      try {
        await startQueuedTurn(owner, sessionId)
      } finally {
        reorderSpy.mockRestore()
      }

      expect((await listPendingUserMessages(owner, sessionId)).map((e) => e.id)).toEqual([
        m2.id,
        m1.id,
      ])
    } finally {
      stateSpy.mockRestore()
      await agentConversations().updateOne({ sessionId }, { $unset: { claudeCodePreview: '' } })
    }
  })

  test('own-queue local CAS retries on restore, cleanup keeps newer-epoch waits, and sweep tolerates null read & stranded ack', async () => {
    const a = sendOf('Restore CAS A')
    const b = sendOf('Other B')
    const c = sendOf('Other C')

    await enqueuePendingUserMessage(owner, sessionId, a)
    await enqueuePendingUserMessage(owner, sessionId, b)
    await enqueuePendingUserMessage(owner, sessionId, c)

    const waitA = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: `i-local-cas-${a.id}`,
      runtimeId,
      item: a,
      queueSequence: await nextQueueSequence(owner, sessionId, teamId),
      promoted: true,
      moveEpoch: 0,
    })
    const stampedA = stampComputerWait(a, waitA)

    await pendingReplace.replacePendingEntry(owner, sessionId, a, stampedA)

    // Finding 1: abandonPromotion restores ordinary copy at index 0 while rewriteLocal locks [c, b] -> CAS retries and preserves restored payload.
    const origAbandon = promotionGuards.abandonReorderedPromotions
    const origWithFence = reorderFence.withReorderFence
    const casSpy = spyOn(reorderFence, 'withReorderFence').mockImplementationOnce(
      async (u, s, ids, run) => {
        await promotionGuards.abandonPromotion(waitA)

        return await origWithFence(u, s, ids, run)
      },
    )

    try {
      const outcome = await reorderOwnQueued({ userId: owner, sessionId }, owner, [
        a.id,
        c.id,
        b.id,
      ])

      expect(outcome).toEqual({ result: [a.id, c.id, b.id] })
    } finally {
      casSpy.mockRestore()
    }

    const q1 = await listPendingUserMessages(owner, sessionId)

    expect(q1.map((e) => e.id)).toEqual([a.id, c.id, b.id])
    expect(q1.find((e) => e.id === a.id)?.computerWait).toBeUndefined()
    expect(q1.find((e) => e.id === a.id)?.renderedText).toBe('Restore CAS A')

    // Finding 2: abandonReorderedPromotions with bumped epoch map keeps a post-reorder wait whose moveEpoch matches the new epoch.
    const d = sendOf('Newer epoch D')

    await enqueuePendingUserMessage(owner, sessionId, d)
    const newerWait = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: `i-newer-epoch-${d.id}`,
      runtimeId,
      item: d,
      queueSequence: await nextQueueSequence(owner, sessionId, teamId),
      promoted: true,
      moveEpoch: 1,
    })

    await origAbandon(owner, sessionId, new Map([[d.id, 1]]))
    expect((await findComputerWait(newerWait._id))?.status).toBe('waiting')

    // Finding 3: null queue read (Redis timeout) does not abandon a stalled live wait.
    const readNullSpy = spyOn(pendingQueue, 'readPendingUserMessages').mockResolvedValueOnce(null)

    try {
      await sweepComputerWaits(new Date(newerWait.acceptedAt.getTime() + 15_000))
    } finally {
      readNullSpy.mockRestore()
    }
    expect((await findComputerWait(newerWait._id))?.status).toBe('waiting')
    expect((await findComputerWait(newerWait._id))?.promotionPending).toBe(true)

    // Finding 4: stranded stamped entry whose earlier ack lost its reply is settled on the next sweep >= 10s.
    await pendingReplace.replacePendingEntry(owner, sessionId, d, stampComputerWait(d, newerWait))
    await sweepComputerWaits(new Date(newerWait.acceptedAt.getTime() + 15_000))
    const settledStranded = await findComputerWait(newerWait._id)

    expect(settledStranded?.status).toBe('waiting')
    expect(settledStranded?.promotionPending).toBeUndefined()
  })

  test('foreground promotion survives dropped ACK reply, queuedTurnEnded ignores null read, and head change preserves reorder epoch', async () => {
    // 1a. Dropped ACK reply on first attempt retries cleanly without abandoning valid promotion.
    const recoverTarget = sendOf('ACK perdido recupera')

    await enqueuePendingUserMessage(owner, sessionId, recoverTarget)
    const realAck = pendingReplace.ackAndVerifyStamp
    let firstAckDropped = true
    const ackSpy = spyOn(pendingReplace, 'ackAndVerifyStamp').mockImplementation(
      async (u, s, m, w) => {
        if (firstAckDropped) {
          firstAckDropped = false
          await realAck(u, s, m, w)

          return 'unknown'
        }

        return await realAck(u, s, m, w)
      },
    )

    try {
      const receipt = await promoteQueuedSend({
        conversation: await conversation(),
        userId: owner,
        messageId: recoverTarget.id,
        intentId: `i-ack-retry-${recoverTarget.id}`,
      })
      const afterRetry = await findComputerWait(receipt.waitId)

      expect(afterRetry?.status).toBe('waiting')
      expect(afterRetry?.promotionPending).toBeUndefined()
      await cancelComputerWait(receipt.waitId, owner)
    } finally {
      ackSpy.mockRestore()
    }

    // 1b. Sustained unknown ACK throws sessionBusy instead of promotion_conflict; sweep settles it.
    const busyTarget = sendOf('ACK perdido constante')

    await enqueuePendingUserMessage(owner, sessionId, busyTarget)
    const unknownAckSpy = spyOn(pendingReplace, 'ackAndVerifyStamp').mockResolvedValue('unknown')

    try {
      await expect(
        promoteQueuedSend({
          conversation: await conversation(),
          userId: owner,
          messageId: busyTarget.id,
          intentId: `i-ack-unknown-${busyTarget.id}`,
        }),
      ).rejects.toMatchObject({ code: 'computer_wait_session_busy' })
    } finally {
      unknownAckSpy.mockRestore()
    }

    const stuckWait = await computerWaits().findOne({
      teamId,
      sessionId,
      messageId: busyTarget.id,
    })

    expect(stuckWait?.status).toBe('waiting')
    expect(stuckWait?.promotionPending).toBe(true)

    await sweepComputerWaits(new Date(stuckWait!.acceptedAt.getTime() + 15_000))
    const healed = await findComputerWait(stuckWait!._id)

    expect(healed?.status).toBe('waiting')
    expect(healed?.promotionPending).toBeUndefined()

    // 2. queuedTurnEnded treats null Redis read as unavailable rather than dispatch_failed.
    const stampedBusy = (await listPendingUserMessages(owner, sessionId)).find(
      (e) => e.id === busyTarget.id,
    )!
    const nullTurnSpy = spyOn(pendingQueue, 'readPendingUserMessages').mockResolvedValueOnce(null)

    try {
      await queuedTurnEnded(owner, sessionId, stampedBusy)
    } finally {
      nullTurnSpy.mockRestore()
    }
    expect((await findComputerWait(stuckWait!._id))?.status).toBe('waiting')

    await removePendingUserMessage(owner, sessionId, busyTarget.id, stuckWait!._id)
    await queuedTurnEnded(owner, sessionId, stampedBusy)
    expect((await findComputerWait(stuckWait!._id))?.terminalReason).toBe('dispatch_failed')

    // 3. Head changing before runnableQueueWithEpochs still captures new head's epoch and never undoes reorder.
    await clearPendingUserMessages(owner, sessionId)
    const sameTs = '2026-12-16T07:50:00.000Z'
    const a = sendOf('Head change A', { receivedAt: sameTs })
    const b = sendOf('Head change B', { receivedAt: sameTs })
    const c = sendOf('Head change C', { receivedAt: sameTs })

    await enqueuePendingUserMessage(owner, sessionId, a)
    await enqueuePendingUserMessage(owner, sessionId, b)
    await enqueuePendingUserMessage(owner, sessionId, c)

    const origList = pendingQueue.listPendingUserMessages
    const headChangeSpy = spyOn(pendingQueue, 'listPendingUserMessages').mockImplementationOnce(
      async (u, s) => {
        const current = await origList(u, s)

        await removePendingUserMessage(u, s, a.id)

        return current
      },
    )
    const stateSpy = spyOn(sessionExecutionState, 'conversationExecutionState').mockResolvedValue({
      schemaVersion: 2,
      state: 'disconnected',
      actions: { send: true },
    } as never)
    const origRequeue = sessionReleased.requeueTurnQueue
    const reorderMidSpy = spyOn(sessionReleased, 'requeueTurnQueue').mockImplementationOnce(
      async (u, s, rest, head, options) => {
        await reorderOwnQueued({ userId: u, sessionId: s }, u, [c.id, b.id])
        await origRequeue(u, s, rest, head, options)
      },
    )

    try {
      await startQueuedTurn(owner, sessionId)
    } finally {
      reorderMidSpy.mockRestore()
      stateSpy.mockRestore()
      headChangeSpy.mockRestore()
    }
    const qAfterHeadChange = await listPendingUserMessages(owner, sessionId)

    expect(qAfterHeadChange.map((e) => e.id)).toEqual([c.id, b.id])
  })

  test('pre-dispatch gate timeout/overtake preserves waiting wait via queuedTurnEnded, and waiting retry updates its current slot', async () => {
    // 1. Pre-dispatch gate failure (epochs === null timeout, then earlier send overtaking head)
    // must keep the held wait 'waiting' and queued in Redis when queuedTurnEnded runs.
    const heldItem = sendOf('Held pre-dispatch')
    const wait = await hold(heldItem)
    const stamped = stampComputerWait(wait.item!, wait)
    const nullSnapshotSpy = spyOn(pendingQueue, 'runnableQueueWithEpochs').mockResolvedValueOnce({
      queue: [],
      epochs: null,
    })

    try {
      await expect(
        authorizeComputerWaitPrompt(stamped, {
          sessionId,
          ownerUserId: owner,
          teamId,
          actorUserId: owner,
          runtimeId,
        }),
      ).rejects.toMatchObject({ status: 503, code: 'computer_wait_storage_unavailable' })
    } finally {
      nullSnapshotSpy.mockRestore()
    }

    const earlier = sendOf('Earlier overtake', { queueSequence: wait.queueSequence! - 1 })

    await enqueuePendingUserMessage(owner, sessionId, earlier)
    await expect(
      authorizeComputerWaitPrompt(stamped, {
        sessionId,
        ownerUserId: owner,
        teamId,
        actorUserId: owner,
        runtimeId,
      }),
    ).rejects.toMatchObject({ status: 409, code: 'computer_wait_closed' })

    // queuedTurnEnded must NOT delete a held wait that never left status='waiting'.
    await queuedTurnEnded(owner, sessionId, stamped)
    expect((await findComputerWait(wait._id))?.status).toBe('waiting')
    expect((await listPendingUserMessages(owner, sessionId)).map((e) => e.id)).toContain(
      heldItem.id,
    )

    // 2. Inserting an earlier sequence ahead of a launched waiting retry updates retry in its current slot (local queue).
    await clearPendingUserMessages(owner, sessionId)
    await cancelComputerWait(wait._id, owner)
    const seq1 = sendOf('Seq 1', { queueSequence: 1 })
    const seq2 = sendOf('Seq 2', { queueSequence: 2 })

    await enqueuePendingUserMessage(owner, sessionId, seq2)
    const stateSpy = spyOn(sessionExecutionState, 'conversationExecutionState').mockResolvedValue({
      schemaVersion: 2,
      state: 'disconnected',
      actions: { send: true },
    } as never)
    const origRequeue = sessionReleased.requeueTurnQueue
    const prependSeq1Spy = spyOn(sessionReleased, 'requeueTurnQueue').mockImplementationOnce(
      async (u, s, rest, head, options) => {
        await origRequeue(u, s, [], seq1)
        await origRequeue(u, s, rest, head, options)
      },
    )

    try {
      await startQueuedTurn(owner, sessionId)
    } finally {
      prependSeq1Spy.mockRestore()
      stateSpy.mockRestore()
    }
    const qLocal = await listPendingUserMessages(owner, sessionId)

    expect(qLocal.map((e) => e.id)).toEqual([seq1.id, seq2.id])
    expect(qLocal[1]?.offlineSince).toBeString()
  })

  test('queuedTurnEnded preserves waiting wait on transient Mongo lookup failure, and authorizeComputerWaitPrompt reverts out-of-order overtake across claim', async () => {
    const heldItem = sendOf('Held race')
    const wait = await hold(heldItem)
    const stamped = stampComputerWait(heldItem, wait)

    await enqueuePendingUserMessage(owner, sessionId, stamped)
    const origFindOne = Reflect.get(Collection.prototype, 'findOne') as (
      this: Collection,
      filter: Record<string, unknown>,
      options?: unknown,
    ) => Promise<unknown>
    let failLookupOnce = true
    const findOneSpy = spyOn(Collection.prototype, 'findOne').mockImplementation(async function (
      this: Collection,
      filter: Record<string, unknown>,
      options?: unknown,
    ) {
      if (
        failLookupOnce &&
        this.collectionName === 'mexerica_computer_waits' &&
        filter._id === wait._id
      ) {
        failLookupOnce = false
        throw new Error('transient mongo lookup failure')
      }

      return await origFindOne.call(this, filter, options)
    } as never)

    try {
      await queuedTurnEnded(owner, sessionId, stamped)
    } finally {
      findOneSpy.mockRestore()
    }
    expect((await findComputerWait(wait._id))?.status).toBe('waiting')
    expect((await listPendingUserMessages(owner, sessionId)).map((e) => e.id)).toEqual([
      heldItem.id,
    ])

    // Inserting an earlier sequence between the initial head check and Mongo claim reverts the claim.
    const earlier = sendOf('Earlier race', { queueSequence: wait.queueSequence! - 1 })
    const origUpdate = Reflect.get(Collection.prototype, 'findOneAndUpdate') as (
      this: Collection,
      filter: Record<string, unknown>,
      update: Record<string, unknown>,
      options?: unknown,
    ) => Promise<unknown>
    let overtaken = false
    const claimSpy = spyOn(Collection.prototype, 'findOneAndUpdate').mockImplementation(
      async function (
        this: Collection,
        filter: Record<string, unknown>,
        update: Record<string, unknown>,
        options?: unknown,
      ) {
        if (
          !overtaken &&
          this.collectionName === 'mexerica_computer_waits' &&
          filter._id === wait._id &&
          filter.status === 'waiting'
        ) {
          overtaken = true
          await enqueuePendingUserMessage(owner, sessionId, earlier)
        }

        return await origUpdate.call(this, filter, update, options)
      } as never,
    )

    try {
      await expect(
        authorizeComputerWaitPrompt(stamped, {
          sessionId,
          ownerUserId: owner,
          teamId,
          actorUserId: owner,
          runtimeId,
        }),
      ).rejects.toMatchObject({ status: 409, code: 'computer_wait_closed' })
    } finally {
      claimSpy.mockRestore()
    }

    const afterWait = await findComputerWait(wait._id)

    expect(afterWait?.status).toBe('waiting')
    expect(afterWait?.deliveryId).toBeUndefined()
    await queuedTurnEnded(owner, sessionId, stamped)
    expect((await listPendingUserMessages(owner, sessionId)).map((e) => e.id)).toEqual([
      earlier.id,
      heldItem.id,
    ])

    // Enqueueing an earlier sequence during the post-claim Mongo barrier lookup also reverts the claim.
    await clearPendingUserMessages(owner, sessionId)
    await enqueuePendingUserMessage(owner, sessionId, stamped)
    const earlierBarrier = sendOf('Earlier during barrier', {
      queueSequence: wait.queueSequence! - 2,
    })
    let racedBarrier = false
    const barrierSpy = spyOn(Collection.prototype, 'findOne').mockImplementation(async function (
      this: Collection,
      filter: Record<string, unknown>,
      options?: unknown,
    ) {
      const res = await origFindOne.call(this, filter, options)

      if (
        !racedBarrier &&
        this.collectionName === 'mexerica_computer_waits' &&
        Array.isArray((filter.status as { $in?: unknown } | undefined)?.$in) &&
        (res as { _id?: unknown; status?: unknown } | null)?._id === wait._id &&
        (res as { status?: unknown } | null)?.status === 'dispatching'
      ) {
        racedBarrier = true
        await enqueuePendingUserMessage(owner, sessionId, earlierBarrier)
      }

      return res
    } as never)

    try {
      await expect(
        authorizeComputerWaitPrompt(stamped, {
          sessionId,
          ownerUserId: owner,
          teamId,
          actorUserId: owner,
          runtimeId,
        }),
      ).rejects.toMatchObject({ status: 409, code: 'computer_wait_closed' })
    } finally {
      barrierSpy.mockRestore()
    }
    const revertedAfterBarrier = await findComputerWait(wait._id)

    expect(racedBarrier).toBe(true)
    expect(revertedAfterBarrier?.status).toBe('waiting')
    expect(revertedAfterBarrier?.deliveryId).toBeUndefined()
    expect((await listPendingUserMessages(owner, sessionId)).map((e) => e.id)).toEqual([
      earlierBarrier.id,
      heldItem.id,
    ])
  })

  test('unstable barrier snapshots fail closed, permanent wait rejection unblocks queue, and abandonPromotion restores original item', async () => {
    // 1. stabilizeBeforeComputerWait fails closed after 4 unstable snapshots (even without dispatchingWaitId)
    // and queued turn runner retries instead of launching out-of-order.
    const later = sendOf('Unstable later', { queueSequence: 20 })
    let seq = 0
    const unstable = await stabilizeBeforeComputerWait(owner, sessionId, async () => ({
      raw: [{ ...later, queueSequence: ++seq }],
      epochs: new Map([[later.id, seq]]),
    }))

    expect(unstable).toEqual({ queue: [], epochs: null })
    await enqueuePendingUserMessage(owner, sessionId, later)
    const nullQueueSpy = spyOn(pendingQueue, 'runnableQueueWithEpochs').mockResolvedValueOnce({
      queue: [],
      epochs: null,
    })
    const retrySpy = spyOn(sessionReleased, 'retryQueuedTurn').mockImplementation(() => {})
    const settledSpy = spyOn(sessionReleased, 'queuedTurnSettled').mockImplementation(() => {})

    try {
      await startQueuedTurn(owner, sessionId)
      expect(retrySpy).toHaveBeenCalledTimes(1)
      expect(settledSpy).not.toHaveBeenCalled()
    } finally {
      nullQueueSpy.mockRestore()
      retrySpy.mockRestore()
      settledSpy.mockRestore()
      await clearPendingUserMessages(owner, sessionId)
    }

    // 2. Permanent pre-dispatch rejection (computer_wait_unsupported) settles wait & removes queued entry.
    const unsupportedItem = sendOf('Needs newer host')
    const wait = await hold(unsupportedItem)
    const stamped = stampComputerWait(wait.item!, wait)
    const follower = sendOf('Run next right away')

    await enqueuePendingUserMessage(owner, sessionId, follower)
    await queuedTurnEnded(
      owner,
      sessionId,
      stamped,
      new AppError(409, 'computer_wait_unsupported', 'Update target'),
    )
    const failedWait = await findComputerWait(wait._id)

    expect(failedWait?.status).toBe('failed')
    expect(failedWait?.terminalReason).toBe('computer_wait_unsupported')
    expect((await listPendingUserMessages(owner, sessionId)).map((e) => e.id)).toEqual([
      follower.id,
    ])
    await clearPendingUserMessages(owner, sessionId)

    // 3. Promotion rollback restores original send metadata/fields (composer, currentUrl, localTools).
    const rich = sendOf('Check @Sam, @Sam, and @Sam', {
      offlineSince: '2026-12-16T00:00:00.000Z',
      chat: {
        streamId: 'stream-rich',
        locale: 'pt-BR',
        localTools: true,
        composer: true,
        currentUrl: 'https://app.example/tasks/1',
        message: {
          id: 'rich-msg',
          role: 'user',
          parts: [{ type: 'text', text: 'Check @Sam, @Sam, and @Sam' }],
        },
      },
      metadata: {
        version: 1,
        source: 'nuphos',
        sentAt: new Date().toISOString(),
        sender: { type: 'user', id: owner, displayName: 'Owner' },
        mentions: [
          { id: 'sam-a', displayName: 'Sam' },
          { id: 'sam-b', displayName: 'Sam' },
          { id: 'sam-a', displayName: 'Sam' },
        ],
      },
    })
    const richItem = {
      ...rich,
      id: 'rich-msg',
      chat: { ...rich.chat!, message: { ...rich.chat!.message, id: 'rich-msg' } },
    }

    await enqueuePendingUserMessage(owner, sessionId, richItem)
    const promotedWait = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: 'intent-rich-rollback',
      runtimeId,
      item: { ...richItem, chat: { ...richItem.chat!, localTools: false } },
      promotionOriginal: promotionOriginalOf(richItem),
      queueSequence: 99,
      promoted: true,
      moveEpoch: 0,
    })

    await pendingReplace.replacePendingEntry(
      owner,
      sessionId,
      richItem,
      stampComputerWait(promotedWait.item!, promotedWait),
    )
    expect(await abandonPromotion(promotedWait)).toBe(true)
    const [restored] = await listPendingUserMessages(owner, sessionId)

    expect(restored?.chat?.localTools).toBe(true)
    expect(restored?.chat?.composer).toBe(true)
    expect(restored?.chat?.currentUrl).toBe('https://app.example/tasks/1')
    expect(restored?.metadata?.mentions).toEqual([
      { id: 'sam-a', displayName: 'Sam' },
      { id: 'sam-b', displayName: 'Sam' },
      { id: 'sam-a', displayName: 'Sam' },
    ])
    const clearedDoc = await findComputerWait(promotedWait._id)

    expect(clearedDoc?.item).toBeUndefined()
    expect(clearedDoc?.promotionOriginal).toBeUndefined()

    // 4. 600 KiB promotion fits under 1 MiB cap, and discard/purge strip promotionOriginal too.
    await clearPendingUserMessages(owner, sessionId)
    const bigText = 'x'.repeat(600 * 1024)
    const bigItem = { ...sendOf(bigText), renderedText: bigText.slice(0, 4_000) }
    const bigWait = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: owner,
      intentId: 'intent-600kib-promo',
      runtimeId,
      item: { ...bigItem, chat: { ...bigItem.chat!, localTools: false } },
      promotionOriginal: promotionOriginalOf(bigItem),
      queueSequence: 100,
      promoted: true,
      moveEpoch: 0,
    })

    expect(bigWait.promotionOriginal).toBeDefined()
    const pastPurge = new Date(Date.now() + 60_000)

    await computerWaits().updateOne(
      { _id: bigWait._id },
      { $set: { status: 'cancelled', purgeAt: pastPurge, terminalAt: new Date() } },
    )
    expect(
      await dismissComputerWaitDraft({ teamId, sessionId, actorUserId: owner }, bigWait._id),
    ).toBe(true)
    const afterDismiss = await findComputerWait(bigWait._id)

    expect(afterDismiss?.item).toBeUndefined()
    expect(afterDismiss?.promotionOriginal).toBeUndefined()
    expect(await purgeComputerWaitPayloads(new Date(pastPurge.getTime() + 1), 10)).toEqual([])
  })

  test('startQueuedTurn avoids tight claim loop on missing barrier and schedules retry on full Redis outage', async () => {
    const missingBarrierWait = await hold(sendOf('Missing barrier entry', { queueSequence: 10 }))
    const queuedLater = sendOf('Queued behind missing barrier', { queueSequence: 20 })

    await enqueuePendingUserMessage(owner, sessionId, queuedLater)
    // Remove only the barrier entry from the queue so Redis mirrors a missing barrier entry while later stays queued.
    await removePendingUserMessage(
      owner,
      sessionId,
      missingBarrierWait.item!.id,
      missingBarrierWait._id,
    )

    // 1. Healthy queue + missing barrier schedules backoff retry instead of settling and tight-looping.
    let claims = 0
    const activeHealthy = spyOn(turnRunner, 'hasActiveAgentRunForSession').mockResolvedValue(false)
    const claimHealthy = spyOn(turnRunner, 'claimAgentRunForSession').mockImplementation(
      async () => {
        claims++

        return () => {
          sessionReleased.sessionReleased(owner, sessionId)
        }
      },
    )
    const retryHealthy = spyOn(sessionReleased, 'retryQueuedTurn')
    const settledHealthy = spyOn(sessionReleased, 'queuedTurnSettled')

    try {
      await startQueuedTurn(owner, sessionId)
      await new Promise((resolve) => setTimeout(resolve, 25))
      expect(claims).toBe(1)
      expect(retryHealthy).toHaveBeenCalledTimes(1)
      expect(settledHealthy).not.toHaveBeenCalled()
    } finally {
      activeHealthy.mockRestore()
      claimHealthy.mockRestore()
      retryHealthy.mockRestore()
      settledHealthy.mockRestore()
      sessionReleased.queuedTurnSettled(owner, sessionId)
    }

    // 2. Full Redis outage: reads fail AND lease claim returns null -> still schedules retry & hasQueuedTranscriptMessage is true.
    const prevRedisEnabled = config.redis.enabled
    const tryRedisSpy = spyOn(pendingMessages, 'tryRedis').mockResolvedValue(null)
    const activeOutage = spyOn(turnRunner, 'hasActiveAgentRunForSession').mockResolvedValue(false)
    const claimOutage = spyOn(turnRunner, 'claimAgentRunForSession').mockResolvedValue(null)
    const launchSpy = spyOn(turnRunner, 'launchQueuedChatTurn')
    const retrySpy = spyOn(sessionReleased, 'retryQueuedTurn').mockImplementation(() => {})
    const settledSpy = spyOn(sessionReleased, 'queuedTurnSettled').mockImplementation(() => {})

    config.redis.enabled = true
    try {
      await startQueuedTurn(owner, sessionId)
      expect(retrySpy).toHaveBeenCalledTimes(1)
      expect(settledSpy).not.toHaveBeenCalled()
      expect(launchSpy).not.toHaveBeenCalled()
      expect(await pendingQueue.hasQueuedTranscriptMessage(owner, sessionId)).toBe(true)
    } finally {
      config.redis.enabled = prevRedisEnabled
      tryRedisSpy.mockRestore()
      activeOutage.mockRestore()
      claimOutage.mockRestore()
      launchSpy.mockRestore()
      retrySpy.mockRestore()
      settledSpy.mockRestore()
    }
  })
})
