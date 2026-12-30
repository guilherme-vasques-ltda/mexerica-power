import { useId, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import {
  CalendarCheck,
  CircleMinus,
  CirclePause,
  CircleQuestionMark,
  CircleX,
  UserCheck,
} from 'lucide-react'

import { Button } from '../../components/ui/button'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import {
  attentionDetail,
  attentionHeadline,
  attentionOpenLabel,
} from '../../mexerica/berga/attention'
import { AutopilotReviewActions } from '../../mexerica/berga/AutopilotReviewActions'
import { openControlTower } from '../../mexerica/berga/navigation'
import { bergaKeys } from '../../mexerica/berga/queries'
import { decideWorkflowRun } from '../../mexerica/projects-area/workflows/client'
import { notifyWorkflowError } from '../../mexerica/projects-area/workflows/errors'
import { openWorkflowsPage } from '../../mexerica/projects-area/workflows/navigation'
import { refreshWorkflows } from '../../mexerica/projects-area/workflows/queries'
import { PAGES_SECTION } from '../../mexerica/settings/catalog'
import { requestSettingsSection } from '../../mexerica/settings-link/openSettings'

import { RoutinePausedDialog } from '../../mexerica/routine-investigation/RoutinePausedDialog'
import { RoutineReconnectItem } from '../../mexerica/routine-reconnect/RoutineReconnectItem'

import type { BergaAttentionItem } from '../../mexerica/berga/contract'

function iconFor(kind: BergaAttentionItem['kind']) {
  if (kind === 'task_failed' || kind === 'workflow_failed') return CircleX
  if (kind === 'step_blocked') return CircleMinus
  if (kind === 'workflow_waiting' || kind === 'workflow_repair') return UserCheck
  if (kind === 'autopilot_review') return CircleQuestionMark
  if (kind === 'page_check') return CalendarCheck

  return CirclePause
}

/**
 * Tasks that failed, routines and automatic checks the server paused, workflows waiting for approval
 * and the monthly question about automatic checks: they wait on the person like a question.
 * "Dismiss" sets one aside on this device.
 */
export function AttentionItems({
  teamId,
  items,
  onOpen,
  onDismiss,
}: {
  teamId: string
  items: readonly BergaAttentionItem[]
  onOpen: (sessionId: string) => void
  onDismiss: (item: BergaAttentionItem) => void
}) {
  const userId = useCurrentUser()?.id ?? ''
  const noticePrefix = useId()
  const [routine, openRoutine] = useState<BergaAttentionItem>()
  const approve = useMutation(
    {
      mutationFn: (item: BergaAttentionItem) => {
        if (!item.projectId || !item.runId) throw new Error('Missing workflow reference')

        return decideWorkflowRun(teamId, item.projectId, item.runId, 'approve')
      },
      onSuccess: async (_run, item) => {
        if (!item.projectId) return
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: bergaKeys.attention(teamId, userId) }),
          refreshWorkflows(teamId, userId, item.projectId),
        ])
      },
      onError: (error: unknown) => notifyWorkflowError(error, t('Could not approve the run')),
    },
    queryClient,
  )

  if (items.length === 0) return null

  return (
    <section
      aria-label={t('Needs a look')}
      className="flex-shrink-0 border-b border-line-control/70"
    >
      <div className="px-4 pt-3 pb-1 text-[12px] font-medium text-tertiary">
        {t('Needs a look')}
      </div>
      <ul>
        {items.map((item) => {
          if (item.kind === 'routine_reconnect')
            return <RoutineReconnectItem key={item.key} {...{ item, teamId, userId }} />

          const detail = attentionDetail(item)
          const { projectId, runId, sessionId } = item
          const withheldNotice =
            item.kind === 'workflow_waiting' && item.resultWithheld && runId
              ? `${noticePrefix}-${runId}`
              : undefined
          const canOpenRoutine = item.kind === 'routine_paused' && item.triggerId !== undefined
          const repair = item.kind === 'workflow_repair'
          const stepFailed = item.kind === 'workflow_failed'
          const workflowWaiting = repair || stepFailed || item.kind === 'workflow_waiting'
          const autopilotPaused = item.kind === 'autopilot_paused'
          const review = item.kind === 'autopilot_review'
          const pageCheck = item.kind === 'page_check'
          const Icon = iconFor(item.kind)

          return (
            <li key={item.key} className="flex items-start gap-2.5 px-4 py-2.5 text-[12.5px]">
              <Icon
                className={`mt-0.5 h-5 w-5 shrink-0 ${
                  workflowWaiting || review || pageCheck ? 'text-status-attention' : 'text-tertiary'
                }`}
                strokeWidth={1.75}
              />
              <span className="min-w-0 flex-1">
                <span className={`block text-main ${review ? '' : 'truncate'}`}>
                  {attentionHeadline(item)}
                </span>
                {withheldNotice && (
                  <span id={withheldNotice} className="block text-secondary">
                    {t('Result withheld')}
                  </span>
                )}
                {detail && (
                  <span className={`block text-tertiary ${review ? '' : 'truncate'}`}>
                    {detail}
                  </span>
                )}
              </span>
              {workflowWaiting ? (
                <>
                  {projectId && runId && !repair && !stepFailed && (
                    <Button
                      size="xs"
                      variant="primary"
                      aria-describedby={withheldNotice}
                      disabled={approve.isPending}
                      onClick={() => approve.mutate(item)}
                    >
                      {t('Approve')}
                    </Button>
                  )}
                  {projectId && (
                    <Button
                      size="xs"
                      variant="secondary"
                      onClick={() => openWorkflowsPage(teamId, projectId)}
                    >
                      {attentionOpenLabel(item.kind)}
                    </Button>
                  )}
                </>
              ) : (
                (canOpenRoutine || (sessionId ?? autopilotPaused)) && (
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() => {
                      if (canOpenRoutine) openRoutine(item)
                      else if (sessionId) onOpen(sessionId)
                      else openControlTower(teamId)
                    }}
                  >
                    {attentionOpenLabel(item.kind)}
                  </Button>
                )
              )}
              {review && (
                <AutopilotReviewActions teamId={teamId} userId={userId} askedAt={item.at} />
              )}
              {pageCheck && (
                <Button
                  size="xs"
                  variant="secondary"
                  onClick={() => requestSettingsSection(PAGES_SECTION)}
                >
                  {attentionOpenLabel(item.kind)}
                </Button>
              )}
              <Button size="xs" variant="ghost" onClick={() => onDismiss(item)}>
                {t('Dismiss')}
              </Button>
            </li>
          )
        })}
      </ul>
      {routine && (
        <RoutinePausedDialog
          key={routine.key}
          teamId={teamId}
          userId={userId}
          item={routine}
          onClose={() => openRoutine(undefined)}
        />
      )}
    </section>
  )
}
