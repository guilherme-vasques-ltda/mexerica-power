// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { CLOSED_DETAILS_PIPELINE } from '@/mexerica/option-images/closed'

import type { ClosedInputRequest, DecisionClosureMeta } from './closed-input-requests'
import type { WaitingAnswer } from '@/lib/agent/waiting-answers'
import type { Document } from 'mongodb'

/** The latest closed requests a conversation keeps; older links read as unavailable. */
export const CLOSED_INPUT_REQUESTS_KEPT = 50

/**
 * Single atomic MongoDB aggregation-pipeline update that removes `id` from `inputRequests`
 * and appends `closedInputRequests` using the live `slackPublishPending` / `slackMessages`
 * on the document at commit time, eliminating any intermediate state without `resolution`.
 */
export function buildAtomicClosePipeline({
  id,
  outcome,
  messageId,
  effectiveResolution,
  forceResolution,
  waitingAnswer,
}: {
  id: string
  outcome: ClosedInputRequest['outcome']
  messageId?: string
  effectiveResolution: DecisionClosureMeta
  forceResolution: boolean
  waitingAnswer?: WaitingAnswer
}): Document[] {
  const inputRequests = { $ifNull: ['$inputRequests', []] }
  const litId = { $literal: id }
  const baseClosed: Record<string, unknown> = {
    id: litId,
    question: '$$req.question',
    stopPoint: '$$req.stopPoint',
    runStopPoints: '$$req.runStopPoints',
    ...CLOSED_DETAILS_PIPELINE,
    outcome: { $literal: outcome },
    ...(messageId && { messageId: { $literal: messageId } }),
    ...(forceResolution && { resolution: { $literal: effectiveResolution } }),
  }
  const hasRefs = { $gt: [{ $size: '$$refs' }, 0] }
  const resolutionPart = forceResolution
    ? []
    : [
        {
          $cond: [
            { $or: [hasRefs, '$$hasPending'] },
            { resolution: { $literal: effectiveResolution } },
            {},
          ],
        },
      ]
  const closedEntryExpr = {
    $let: {
      vars: {
        req: {
          $arrayElemAt: [
            { $filter: { input: inputRequests, as: 'item', cond: { $eq: ['$$item.id', litId] } } },
            0,
          ],
        },
      },
      in: {
        $let: {
          vars: {
            refs: { $cond: [{ $isArray: '$$req.slackMessages' }, '$$req.slackMessages', []] },
            hasPending: { $eq: ['$$req.slackPublishPending', true] },
          },
          in: {
            $mergeObjects: [
              baseClosed,
              ...resolutionPart,
              { $cond: [hasRefs, { slackMessages: '$$refs' }, {}] },
            ],
          },
        },
      },
    },
  }
  const waitSet = waitingAnswer
    ? {
        waitingAnswers: {
          $concatArrays: [{ $ifNull: ['$waitingAnswers', []] }, [{ $literal: waitingAnswer }]],
        },
      }
    : {}

  return [
    {
      $set: {
        inputRequests: {
          $filter: { input: inputRequests, as: 'item', cond: { $ne: ['$$item.id', litId] } },
        },
        closedInputRequests: {
          $slice: [
            { $concatArrays: [{ $ifNull: ['$closedInputRequests', []] }, [closedEntryExpr]] },
            -CLOSED_INPUT_REQUESTS_KEPT,
          ],
        },
        ...waitSet,
      },
    },
  ]
}
