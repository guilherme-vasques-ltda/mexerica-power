// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Execution-bound direct-owner provenance guard and durable in-flight fence for steering (MEP-900).
import { agentConversations, getConversationBySessionId } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'

export type PendingUnsignedSteer = {
  id: string
  turnKey: string
  state: 'pending' | 'uncertain'
  createdAt: Date
}

export type SteerSettlementOutcome = 'injected' | 'refused' | 'uncertain'

export type ExecutionBoundSteerFence = {
  turnKey: string
  settle: (outcome: SteerSettlementOutcome, confirmedExecutionId?: string) => Promise<void>
}

const steerUnavailable = (message: string) =>
  new AppError(409, 'runtime_steering_unavailable', message)

const REVOKE_DIRECT = {
  'claudeCodePreviewContext.ownerRequestId': '' as const,
  'claudeCodePreviewContext.directTurnNonce': '' as const,
}

async function readLiveTurnKeyOrFail(sessionId: string): Promise<string> {
  let live

  try {
    live = await getConversationBySessionId(sessionId)
  } catch {
    throw steerUnavailable('Could not verify the active execution before steering')
  }
  const activeTurnKey = live?.claudeCodePreviewContext?.activeTurnKey?.trim()

  if (!activeTurnKey || live?.claudeCodePreviewContext?.activeTurnCompaction) {
    throw steerUnavailable('No active execution is running for steering')
  }

  return activeTurnKey
}

async function latchUncertainFence(sessionId: string, messageId: string): Promise<void> {
  await agentConversations()
    .updateOne(
      { sessionId, 'pendingUnsignedSteers.id': messageId },
      {
        $unset: REVOKE_DIRECT,
        $set: { 'pendingUnsignedSteers.$.state': 'uncertain' as const },
      },
    )
    .catch(() => {
      // Fence entry stays in pendingUnsignedSteers (fail-closed) until session reset.
    })
}

async function settleInjectedFence(
  sessionId: string,
  turnKey: string,
  messageId: string,
  confirmedExecutionId?: string,
): Promise<void> {
  // Never release the fence unless OpenAB explicitly confirmed the exact server-generated
  // executionId. Omitted or mismatched executionId (e.g. mid-flight rotation) latches `uncertain`.
  if (confirmedExecutionId === undefined || confirmedExecutionId !== turnKey) {
    await latchUncertainFence(sessionId, messageId)

    return
  }
  await agentConversations()
    .updateOne(
      { sessionId, 'claudeCodePreviewContext.activeTurnKey': turnKey },
      { $unset: REVOKE_DIRECT },
    )
    .catch(() => {
      /* best effort; direct fields were already unset before RPC */
    })
  await agentConversations()
    .updateOne({ sessionId }, { $pull: { pendingUnsignedSteers: { id: messageId } } })
    .catch(() => {
      /* fence remains active (fail-closed) */
    })
}

/**
 * Binds runtime steering to one exact execution (`expectedTurnKey`) and fails closed if the
 * execution is missing, rotated, or cannot be verified. For non-direct steers, atomically revokes
 * direct-owner provenance (`ownerRequestId` & `directTurnNonce`) conditioned on `activeTurnKey`
 * and installs a durable `pendingUnsignedSteers` fence (no silent TTL expiry). Uncertain outcomes
 * or unconfirmed injections across a turn rotation remain latched until the runtime session ends.
 */
export async function prepareExecutionBoundSteer(params: {
  sessionId: string
  expectedTurnKey?: string
  messageId: string
  keepDirectOwnerProvenance?: boolean
}): Promise<ExecutionBoundSteerFence> {
  const { sessionId, messageId, keepDirectOwnerProvenance } = params
  const turnKey = params.expectedTurnKey?.trim()

  if (!turnKey) {
    throw steerUnavailable('An active execution identifier is required before steering')
  }
  if (keepDirectOwnerProvenance) {
    const liveTurnKey = await readLiveTurnKeyOrFail(sessionId)

    if (liveTurnKey !== turnKey) {
      throw steerUnavailable('The running turn ended or rotated before steering could be delivered')
    }

    return { turnKey, settle: () => Promise.resolve() }
  }

  let updated: { matchedCount: number }

  try {
    updated = await agentConversations().updateOne(
      {
        sessionId,
        'claudeCodePreviewContext.activeTurnKey': turnKey,
        'claudeCodePreviewContext.activeTurnCompaction': { $ne: true },
        // A turn that has the project's folder takes nothing its person did not type (MEP-2839).
        'projectFolder.turnKey': { $ne: turnKey },
      },
      {
        $unset: REVOKE_DIRECT,
        $push: {
          pendingUnsignedSteers: {
            id: messageId,
            turnKey,
            state: 'pending' as const,
            createdAt: new Date(),
          },
        },
      },
    )
  } catch {
    throw steerUnavailable('Could not atomically fence direct provenance before steering')
  }
  if (updated.matchedCount === 0) {
    throw steerUnavailable('The running turn ended or rotated before steering could be delivered')
  }

  let settled = false

  return {
    turnKey,
    settle: async (outcome: SteerSettlementOutcome, confirmedExecutionId?: string) => {
      if (settled) return
      settled = true
      if (outcome === 'refused') {
        await agentConversations()
          .updateOne({ sessionId }, { $pull: { pendingUnsignedSteers: { id: messageId } } })
          .catch(() => {
            /* fence remains active (fail-closed) */
          })

        return
      }
      if (outcome === 'injected') {
        await settleInjectedFence(sessionId, turnKey, messageId, confirmedExecutionId)

        return
      }
      await latchUncertainFence(sessionId, messageId)
    },
  }
}

function readConfirmedExecutionId(result: unknown): string | undefined {
  if (!result || typeof result !== 'object') return undefined
  const raw = (result as { executionId?: unknown }).executionId

  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined
}

function isDefinitePreDeliveryRefusal(result: unknown): boolean {
  if (!result || typeof result !== 'object') return false

  return (result as { preDeliveryRefusal?: unknown }).preDeliveryRefusal === true
}

/**
 * Runs an execution-bound runtime steer inside the durable provenance fence.
 * Only OpenAB's own pre-write refusal (`preDeliveryRefusal: true`, emitted before `stdin.write_all`
 * and stripped from any provider response) releases the fence; ALL post-write outcomes without
 * `preDeliveryRefusal: true` (including `promptRequired`), ALL thrown errors, and any omitted or
 * mismatched `executionId` stay durably latched as `uncertain`.
 */
export async function deliverFencedSteer<T>(params: {
  sessionId: string
  expectedTurnKey?: string
  messageId: string
  keepDirectOwnerProvenance?: boolean
  send: (executionId: string) => Promise<T>
  checkRefused: (result: T) => Error | null | undefined
}): Promise<T> {
  const fence = await prepareExecutionBoundSteer(params)

  try {
    const result = await params.send(fence.turnKey)
    const refused = params.checkRefused(result)

    if (refused) {
      await fence.settle(isDefinitePreDeliveryRefusal(result) ? 'refused' : 'uncertain')
      throw refused
    }
    await fence.settle('injected', readConfirmedExecutionId(result))

    return result
  } catch (error) {
    await fence.settle('uncertain')
    throw error
  }
}
