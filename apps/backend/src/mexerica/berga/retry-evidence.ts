import { logError } from '@/lib/observability'

import { bergaRequests } from './dispatch-store'

/** Only output from the currently claimed retry may confirm it. */
export async function confirmRetryOutput(
  scope: { teamId: string; userId: string; sessionId: string },
  inputId?: string,
) {
  if (!inputId?.startsWith(`delegation-${scope.sessionId}-retry-`)) return
  await bergaRequests()
    .updateOne(
      {
        teamId: scope.teamId,
        userId: scope.userId,
        status: 'running',
        stopRequestedAt: { $exists: false },
        steps: {
          $elemMatch: {
            sessionId: scope.sessionId,
            status: 'running',
            retryId: inputId,
            retriedAt: { $exists: true },
            retryRespondedAt: { $exists: false },
          },
        },
      },
      { $set: { 'steps.$.retryRespondedAt': new Date() } },
    )
    .catch((error: unknown) => logError('berga.retry_evidence_failed', error))
}
