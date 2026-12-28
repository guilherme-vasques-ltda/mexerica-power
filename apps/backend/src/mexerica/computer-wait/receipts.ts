// MEP-796 §10.5: a held send whose prompt left for the runtime without an acknowledgement (a
// dropped connection, a backend restart mid-dispatch) is never sent blindly again. The runtime
// is asked about that attempt's delivery id; its answer is final either way, because a question
// about an id it never saw revokes the id (openab-gateway computer_wait.rs):
// - accepted: the agent took it. The message goes in the conversation and the send is done.
// - unsent: it never ran and never will. The send waits again under its original deadline.
// - uncertain: the runtime stopped mid-handoff. The sender recovers it as a draft, by hand.
// A runtime that cannot be reached is asked again later; nothing runs meanwhile.
import { getConversationBySessionId } from '@/lib/agent/db'
import { enqueuePendingUserMessage } from '@/lib/agent/pending-messages'
import { listPendingUserMessages, takePendingUserMessages } from '@/lib/agent/pending-queue'
import { claimAgentRunForSession } from '@/lib/agent/run-admission'
import { computerWaitEnded } from '@/lib/agent/session-released'
import { OpenAbRpcError } from '@/lib/claude-code-preview/acp-refusal-notice'
import { controlRegistry } from '@/lib/claude-code-preview/agent-chat-registry'
import { resolveConversationChatRuntime } from '@/lib/claude-code-preview/conversation-chat-route'
import { logError, logEvent } from '@/lib/observability'

import { publishComputerWaitExpiry } from './notice'
import { stampComputerWait } from './store'
import {
  findComputerWait,
  markComputerWaitDispatched,
  markDeliveryUnconfirmed,
  revertUnsentDispatch,
  settleComputerWait,
} from './transitions'

import type { ComputerWait } from './store'

export type ReceiptState = 'accepted' | 'unsent' | 'uncertain'
export type ReconcileOutcome = 'dispatched' | 'waiting' | 'expired' | 'uncertain' | 'pending'

/** How long an unreachable runtime is left before it is asked again. */
export const RECEIPT_RETRY_MS = 60_000
const METHOD_NOT_FOUND = -32601

type ReceiptDeps = {
  /** Stores the accepted message in its conversation, as an acknowledged turn would have. */
  persistAccepted?: (wait: ComputerWait) => Promise<void>
  /** Asks the runtime; null when it cannot be reached. Replaced in tests. */
  ask?: (wait: ComputerWait) => Promise<ReceiptState | null>
}

const deps: ReceiptDeps = {}

export function configureComputerWaitReceipts(next: ReceiptDeps): void {
  Object.assign(deps, next)
}

async function askRuntime(wait: ComputerWait): Promise<ReceiptState | null> {
  if (!wait.deliveryId) return 'uncertain'
  try {
    const { endpoint } = await resolveConversationChatRuntime(wait.teamId, null, {
      userId: wait.ownerUserId,
      runtimeId: wait.runtimeId,
      purpose: 'control',
    })
    const client = await controlRegistry.acquire(wait.teamId, endpoint)

    if (!client.computerWaitReceipt) return 'uncertain'
    const { state } = await client.computerWaitReceipt(wait.deliveryId)

    return state === 'accepted' || state === 'unsent' ? state : 'uncertain'
  } catch (error) {
    // A gateway without receipts cannot answer: never guess that it did not run.
    if (error instanceof OpenAbRpcError && error.code === METHOD_NOT_FOUND) return 'uncertain'

    return null
  }
}

async function dropQueuedCopy(wait: ComputerWait) {
  const queued = (await listPendingUserMessages(wait.ownerUserId, wait.sessionId)).filter(
    (message) => message.computerWait?.waitId === wait._id,
  )

  if (queued.length) await takePendingUserMessages(wait.ownerUserId, wait.sessionId, queued)
}

/** Back in its place in the queue, from its record (its sequence keeps the order). */
async function requeue(wait: ComputerWait) {
  const conversation = await getConversationBySessionId(wait.sessionId)
  const queued = await listPendingUserMessages(wait.ownerUserId, wait.sessionId)

  if (conversation?.userId !== wait.ownerUserId || !wait.item) return
  if (!queued.some((message) => message.id === wait.messageId))
    await enqueuePendingUserMessage(
      wait.ownerUserId,
      wait.sessionId,
      stampComputerWait(wait.item, wait),
    )
}

async function settleAnswer(
  wait: ComputerWait,
  deliveryId: string,
  state: ReceiptState,
  now: Date,
) {
  if (state === 'accepted') {
    const completed = await markComputerWaitDispatched(wait._id, deliveryId, now, async () => {
      await deps.persistAccepted?.(wait)
    })

    if (!completed) return null
    await dropQueuedCopy(wait)

    return 'dispatched' as const
  }
  if (state === 'unsent') {
    const back = await revertUnsentDispatch(wait._id, deliveryId, now)

    if (back) {
      await requeue(back)

      return 'waiting' as const
    }
  }
  const expired = state === 'unsent'
  const settled = await settleComputerWait(
    wait._id,
    expired ? 'expired' : 'failed',
    expired ? 'computer_wait_deadline' : 'delivery_uncertain',
    now,
    deliveryId,
  )

  if (!settled) return null
  await dropQueuedCopy(wait)
  if (expired) await publishComputerWaitExpiry(settled)

  return expired ? ('expired' as const) : ('uncertain' as const)
}

/** Settles one attempt while its ending turn or the receipt reader holds the session. */
export async function reconcileComputerWait(
  waitId: string,
  { ending = false, now = new Date() }: { ending?: boolean; now?: Date } = {},
): Promise<ReconcileOutcome | null> {
  const current = await findComputerWait(waitId)

  if (current?.status !== 'dispatching' || !current.deliveryId) return null
  const release = ending
    ? undefined
    : await claimAgentRunForSession(current.ownerUserId, current.sessionId)

  if (!ending && !release) return 'pending'
  try {
    // A different attempt may have won while this replica was claiming the session.
    const wait = await findComputerWait(waitId)
    const deliveryId = current.deliveryId

    if (wait?.status !== 'dispatching' || wait.deliveryId !== deliveryId) return null
    if (!wait.runtimeAcceptedAt && !(await markDeliveryUnconfirmed(waitId, deliveryId, now)))
      return null
    const state = wait.runtimeAcceptedAt ? 'accepted' : await (deps.ask ?? askRuntime)(wait)

    if (!state && now < wait.expiresAt) {
      await markDeliveryUnconfirmed(
        waitId,
        deliveryId,
        now,
        new Date(now.getTime() + RECEIPT_RETRY_MS),
      )
      logEvent('info', 'agent.computer_wait.receipt_unreachable', { wait_id: waitId })

      return 'pending'
    }
    // An absent runtime cannot hold the session past the original deadline. The
    // prompt may already have run, so only explicit draft recovery is allowed.
    const receipt = state ?? 'uncertain'
    const outcome = await settleAnswer(wait, deliveryId, receipt, now)

    if (outcome) {
      logEvent(outcome === 'uncertain' ? 'warn' : 'info', 'agent.computer_wait.reconciled', {
        wait_id: waitId,
        session_id: wait.sessionId,
        receipt,
        outcome,
      })
      // Held for the receipt, the session is let go below, and that starts the queue.
      computerWaitEnded(wait.ownerUserId, wait.sessionId)
    }

    return outcome
  } finally {
    release?.()
  }
}

/** The same, for a sweep or a reconnect: a failure is logged and asked about again later. */
export async function reconcileQuietly(waitId: string, ending = false): Promise<void> {
  await reconcileComputerWait(waitId, { ending }).catch((error: unknown) => {
    logError('agent.computer_wait.reconcile_failed', error, { wait_id: waitId })
  })
}
