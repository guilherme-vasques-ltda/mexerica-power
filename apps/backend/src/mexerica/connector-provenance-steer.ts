// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Execution-bound direct-owner provenance guard and in-flight fence for runtime steering (MEP-900).
import { agentConversations, getConversationBySessionId } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'

const STEER_FENCE_TTL_MS = 30_000

export type SteerSettlementOutcome = 'injected' | 'refused' | 'uncertain'

export type ExecutionBoundSteerFence = {
  turnKey: string
  settle: (outcome: SteerSettlementOutcome) => Promise<void>
}

const steerUnavailable = (message: string) =>
  new AppError(409, 'runtime_steering_unavailable', message)

async function readLiveTurnKeyOrFail(sessionId: string): Promise<string> {
  let live

  try {
    live = await getConversationBySessionId(sessionId)
  } catch {
    throw steerUnavailable('Could not verify the active execution before steering')
  }
  const activeTurnKey = live?.claudeCodePreviewContext?.activeTurnKey?.trim()

  if (!activeTurnKey) {
    throw steerUnavailable('No active execution is running for steering')
  }

  return activeTurnKey
}

/**
 * Binds runtime steering to one exact execution (`expectedTurnKey`) and fails closed if the
 * execution is missing, rotated, or cannot be verified. For non-direct steers, atomically revokes
 * direct-owner provenance (`ownerRequestId` & `directTurnNonce`) conditioned on `activeTurnKey`
 * and installs a TTL-bounded `pendingUnsignedSteers` fence for the full duration of the RPC so a
 * successor turn cannot retain `owner_direct` if the steer races across a turn boundary.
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

  const expiresAt = new Date(Date.now() + STEER_FENCE_TTL_MS)
  let updated: { matchedCount: number }

  try {
    updated = await agentConversations().updateOne(
      { sessionId, 'claudeCodePreviewContext.activeTurnKey': turnKey },
      {
        $unset: {
          'claudeCodePreviewContext.ownerRequestId': '',
          'claudeCodePreviewContext.directTurnNonce': '',
        },
        $push: { pendingUnsignedSteers: { id: messageId, expiresAt } } as never,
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
    settle: async (outcome: SteerSettlementOutcome) => {
      if (settled) return
      settled = true
      const update =
        outcome === 'refused'
          ? { $pull: { pendingUnsignedSteers: { id: messageId } } }
          : {
              $unset: {
                'claudeCodePreviewContext.ownerRequestId': '' as const,
                'claudeCodePreviewContext.directTurnNonce': '' as const,
              },
              $pull: { pendingUnsignedSteers: { id: messageId } },
            }

      await agentConversations()
        .updateOne({ sessionId }, update)
        .catch(() => {
          // Fence remains active until STEER_FENCE_TTL_MS (fail-closed).
        })
    },
  }
}

/**
 * Runs an execution-bound runtime steer inside the provenance fence, settling as `refused`,
 * `injected`, or `uncertain` so no race across a turn rotation can preserve `owner_direct`.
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
      await fence.settle('refused')
      throw refused
    }
    await fence.settle('injected')

    return result
  } catch (error) {
    await fence.settle('uncertain')
    throw error
  }
}
