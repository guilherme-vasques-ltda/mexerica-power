// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Execution-bound direct-owner provenance guard for runtime steering (MEP-900).
import { getConversationBySessionId } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'

import { insertedUnsigned } from './owner-typed'

/**
 * Verifies the running turn did not rotate since the steer was authorized, and revokes
 * direct-owner provenance (`directTurnNonce` & `ownerRequestId`) before delivering any
 * non-direct steer so no in-flight or post-steer tool call can bypass provenance stamping.
 */
export async function guardSteerDirectProvenance(params: {
  sessionId: string
  expectedTurnKey?: string
  keepDirectOwnerProvenance?: boolean
}): Promise<void> {
  const { sessionId, expectedTurnKey, keepDirectOwnerProvenance } = params

  if (expectedTurnKey) {
    const live = await getConversationBySessionId(sessionId).catch(() => null)
    const liveTurnKey = live?.claudeCodePreviewContext?.activeTurnKey

    if (live && liveTurnKey !== expectedTurnKey) {
      throw new AppError(
        409,
        'runtime_steering_unavailable',
        'The running turn ended or rotated before steering could be delivered',
      )
    }
  }
  if (!keepDirectOwnerProvenance) await insertedUnsigned(sessionId)
}
