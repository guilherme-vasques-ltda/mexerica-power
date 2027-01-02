// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { noteYes } from '@/mexerica/decision-cards/claimed-yes'
import { finishApprovalWait, registerApprovalCard } from '@/mexerica/decision-cards/store'

import { forgetLocalRoute, lookupPreviewRoute, storePreviewRoute } from './decision-routes'
import { waitForPreviewDecision } from './decision-wait-loop'
import { requireNativeCuaSummary } from './native-cua-summary-receipt'
import { runtimeRequestStore } from './runtime-request-store'

import type { WaitAddress } from './decision-routes'
import type { PreviewDecisionWait } from './decision-wait-loop'
import type { NativeCuaApprovalSummary } from '@/mexerica/computer-use/native-cua'
import type { CardExtras, CardRecord } from '@/mexerica/plan-status-approval/card'

export type PreviewWaitKind =
  | 'permission-grant'
  | 'client-tool'
  | 'agent-permission'
  /** An approval card a Nuphos tool shows itself, such as an app Computer Use asks to control. */
  | 'authorization-rule'

export type PreviewWait = {
  waitId: string
  userId: string
  sessionId: string
  kind: PreviewWaitKind
  /** Entity the decision is about (proposalId, ruleId, tool name). */
  ref?: string
  /** A client tool's full call, so the desktop can run it from the runtime snapshot alone. */
  clientTool?: PreviewClientToolCall
  /** The call an agent asks to run, so a list of waits can show what is being approved. */
  toolCall?: PreviewToolCall
  nativeCuaSummary?: NativeCuaApprovalSummary
  createdAt: number
  /** Server-owned metadata. Never contains the command or its inputs. */
  approvalCard?: CardRecord
  /** Tells the exact call without what it says (decision-cards/kept-yes). */
  call?: string
  deadlineAt?: number
}

export type PreviewToolCall = { title: string; input?: unknown } & CardExtras

export const SHOWN_INPUT_CHARS = 8000

/** A call as a list of waits carries it: what it was given is cut long, so a snapshot stays small. */
export function previewToolCall(title: string, input: unknown): PreviewToolCall {
  if (input === undefined) return { title }
  const text = JSON.stringify(input) ?? ''

  return {
    title,
    input: text.length > SHOWN_INPUT_CHARS ? `${text.slice(0, SHOWN_INPUT_CHARS)}…` : input,
  }
}

export type PreviewClientToolCall = {
  toolName: string
  input?: unknown
  /** Stream of the run that made the call; only the client that started it may run the tool. */
  streamId?: string
}

export type PreviewDecision = {
  payload: Record<string, unknown>
  kind?: PreviewWaitKind
  streamId?: string
  resolvedAt: number
  /** Only set by the backend deadline, at the same arbitration point as a click. */
  timedOut?: true
}

export async function registerPreviewWait(args: {
  userId: string
  sessionId: string
  kind: PreviewWaitKind
  ref?: string
  waitId?: string
  clientTool?: PreviewClientToolCall
  toolCall?: PreviewToolCall
  approvalCard?: NonNullable<PreviewWait['approvalCard']>
  call?: string
  timeoutMs?: number
  nativeCuaSummary?: NativeCuaApprovalSummary
}): Promise<PreviewWait> {
  const { timeoutMs, ...request } = args
  const createdAt = Date.now()
  let wait: PreviewWait = {
    ...request,
    waitId: args.waitId ?? randomUUID(),
    createdAt,
    ...(timeoutMs !== undefined && { deadlineAt: createdAt + timeoutMs }),
  }
  const registered = await runtimeRequestStore(args.sessionId, {
    operation: 'register',
    userId: args.userId,
    waitId: wait.waitId,
    wait,
  })

  wait = registered.wait as PreviewWait
  try {
    const owner = await registerApprovalCard(wait)

    // A send may join the queue just before the runtime registers this wait.
    if (owner && wait.approvalCard?.chatClosable) {
      const queued = await listPendingUserMessages(owner, wait.sessionId)

      const send = queued.find(
        (message) => message.actorUserId === wait.userId && message.chat?.composer,
      )

      if (send)
        await resolvePreviewDecision({
          ...wait,
          payload: {
            decision: 'rejected',
            reason: 'superseded_by_user_message',
            messageId: send.id,
          },
        })
    }
  } catch (error) {
    await expirePreviewWait(wait).catch(() => {})
    throw error
  }
  await storePreviewRoute(wait)

  return wait
}

export async function readPreviewRequest(
  address: WaitAddress,
): Promise<{ wait: PreviewWait | null; decision: PreviewDecision | null }> {
  return (await runtimeRequestStore(address.sessionId, {
    operation: 'read',
    userId: address.userId,
    waitId: address.waitId,
  })) as { wait: PreviewWait | null; decision: PreviewDecision | null }
}

export async function findPreviewWaitByRef(
  kind: PreviewWaitKind,
  ref: string,
): Promise<PreviewWait | null> {
  const address = await lookupPreviewRoute(kind, ref)

  return address ? findPendingPreviewWait(address) : null
}

export async function findPendingPreviewWait(address: WaitAddress): Promise<PreviewWait | null> {
  const { wait, decision } = await readPreviewRequest(address)

  if (decision || wait?.userId !== address.userId || wait.sessionId !== address.sessionId)
    return null

  return wait.waitId === address.waitId ? wait : null
}

export async function listPendingPreviewWaits(
  userId: string,
  sessionId: string,
): Promise<PreviewWait[]> {
  const result = await runtimeRequestStore(sessionId, { operation: 'list', userId })

  return (result.waits as PreviewWait[]).sort((a, b) => a.createdAt - b.createdAt)
}

type ResolveDecision = WaitAddress & { payload: Record<string, unknown>; streamId?: string }

export async function resolvePreviewDecision(args: ResolveDecision): Promise<boolean> {
  const { decision, reason } = args.payload
  const yes = decision === 'approved'

  if (!yes && (decision !== 'rejected' || reason !== undefined)) return settlePreviewDecision(args)
  const wait = await findPendingPreviewWait(args)

  if (!wait) return false
  if (yes && Date.now() < (wait.deadlineAt ?? Infinity)) await requireNativeCuaSummary(wait)
  if (wait.deadlineAt !== undefined && Date.now() >= wait.deadlineAt) {
    if ((await settlePreviewDecision({ ...args, payload: {} }, true)) && wait.approvalCard)
      await finishApprovalWait(args, 'timed_out', new Date(), wait.toolCall)

    return false
  }
  if (!(await settlePreviewDecision(args))) return false

  return yes && wait.approvalCard ? noteYes(args, args.payload.resolutionId) : true
}

export async function settlePreviewDecision(
  args: ResolveDecision,
  timedOut?: true,
): Promise<boolean> {
  const result = await runtimeRequestStore(args.sessionId, {
    operation: 'resolve',
    userId: args.userId,
    waitId: args.waitId,
    decision: {
      payload: args.payload,
      ...(args.streamId ? { streamId: args.streamId } : {}),
      ...(timedOut && { timedOut }),
    },
  })

  if (result.resolved === true) forgetLocalRoute(args)

  return result.resolved === true
}

export async function resolvePreviewDecisionByRef(args: {
  kind: PreviewWaitKind
  ref: string
  payload: Record<string, unknown>
}): Promise<boolean> {
  const wait = await findPreviewWaitByRef(args.kind, args.ref)

  return wait ? resolvePreviewDecision({ ...wait, payload: args.payload }) : false
}

export async function expirePreviewWait(args: WaitAddress): Promise<void> {
  await runtimeRequestStore(args.sessionId, {
    operation: 'expire',
    userId: args.userId,
    waitId: args.waitId,
  })
  forgetLocalRoute(args)
}

/**
 * Resolve every pending wait of the given kinds as rejected. A wait outlives
 * neither the turn it parked nor the user's attention: whatever ends one — a
 * new message, a cancel — ends the other.
 */
export async function abandonPendingPreviewWaits(args: {
  userId: string
  sessionId: string
  kinds?: PreviewWaitKind[]
  reason: string
  supersededByUserId?: string
  waitId?: string
}): Promise<number> {
  const waits = (await listPendingPreviewWaits(args.userId, args.sessionId)).filter(
    (wait) =>
      (!args.waitId || args.waitId === wait.waitId) &&
      (!args.kinds || args.kinds.includes(wait.kind)),
  )
  let abandoned = 0

  for (const wait of waits) {
    const resolved = await resolvePreviewDecision({
      userId: wait.userId,
      sessionId: wait.sessionId,
      waitId: wait.waitId,
      payload: {
        decision: 'rejected',
        reason: args.reason,
        ...(args.supersededByUserId ? { supersededByUserId: args.supersededByUserId } : {}),
      },
    })

    if (resolved) abandoned++
  }

  return abandoned
}

export async function supersedePendingAgentPermissions(args: {
  userId: string
  sessionId: string
  supersededByUserId?: string
  waitId?: string
}): Promise<number> {
  return abandonPendingPreviewWaits({
    ...args,
    kinds: ['agent-permission'],
    reason: 'superseded_by_user_message',
  })
}

export function awaitPreviewDecision(args: PreviewDecisionWait) {
  return waitForPreviewDecision(args, {
    read: readPreviewRequest,
    settle: settlePreviewDecision,
    expire: expirePreviewWait,
  })
}

export async function takePreviewDecision(
  userId: string,
  sessionId: string,
  waitId: string,
): Promise<PreviewDecision | null> {
  return (await readPreviewRequest({ userId, sessionId, waitId })).decision
}

export { localPreviewRouteCount, resetLocalPreviewWaits } from './decision-routes'
