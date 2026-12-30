import { t } from '../../i18n'

import { hasUsageHold, reviewerStatus } from './request-status'
import { stepProgress, towerStatusOf } from './tower-model'

import type { FeedRow } from './TowerFeedRow'
import type { useTower } from './useTower'

export function towerFeedRows(
  state: ReturnType<typeof useTower>,
  onOpenConversation: (sessionId: string) => void,
  setAnswering: (sessionId: string) => void,
  setInspecting: (requestId: string) => void,
  allowAdjustments: boolean,
): FeedRow[] {
  return [
    ...state.groups.flatMap((group) =>
      group.rows.map((row) => ({
        key: row.sessionId,
        status: row.live,
        title: row.title,
        who: row.botName,
        model: row.model,
        updatedAt: row.updatedAt,
        requester: row.requester,
        project: row.project?.name,
        prs: row.prs,
        onOpen: () => onOpenConversation(row.sessionId),
        onAnswer:
          row.live === 'attention'
            ? () => {
                if (state.questionFor(row.sessionId)) setAnswering(row.sessionId)
                else state.answerInInbox(row)
              }
            : undefined,
      })),
    ),
    ...state.requests.map((request) => ({
      key: `request:${request.id}`,
      status: towerStatusOf(request.status),
      title: request.title,
      note: hasUsageHold(request)
        ? t('Usage limit reached')
        : (reviewerStatus(request) ?? t('{done} of {total} steps', stepProgress(request))),
      updatedAt: request.createdAt,
      onOpen: () => onOpenConversation(request.originSessionId),
      ...((allowAdjustments && request.canInspectAdjustments) ||
      request.steps.some((step) => step.sessionId && state.questionFor(step.sessionId))
        ? { onInspect: () => setInspecting(request.id) }
        : {}),
    })),
  ]
}
