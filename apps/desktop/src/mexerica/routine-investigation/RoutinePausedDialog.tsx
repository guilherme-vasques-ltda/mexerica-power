// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation, useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { LoadFailed } from '../../views/settings/shared'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'
import { startWorkflowRun } from '../projects-area/workflows/client'
import { notifyWorkflowError } from '../projects-area/workflows/errors'
import { runDateLabel } from '../projects-area/workflows/labels'
import { openWorkflowsPage } from '../projects-area/workflows/navigation'
import { refreshWorkflows } from '../projects-area/workflows/queries'

import {
  investigationWorkflows,
  loadNoticedTrigger,
  routineInvestigationKeys,
  stillPaused,
} from './routineInvestigation'

import type { BergaAttentionItem } from '../berga/contract'

/** Opening a notice reads its automation. Starting a separate repair run needs another press. */
export function RoutinePausedDialog({
  teamId,
  userId,
  item,
  onClose,
}: {
  teamId: string
  userId: string
  item: BergaAttentionItem
  onClose: () => void
}) {
  const { triggerId, configRevision } = item
  const key = routineInvestigationKeys.trigger(teamId, userId, triggerId)
  const notice = useQuery(
    {
      queryKey: key,
      gcTime: 0,
      refetchOnMount: 'always',
      queryFn: async () => (await loadNoticedTrigger(teamId, userId, item)) ?? null,
    },
    queryClient,
  )
  const trigger = notice.isSuccess ? notice.data : undefined
  const current = trigger && !notice.isFetching && stillPaused(trigger, configRevision)
  const sessionId = current ? trigger.targetSessionId : undefined
  const recipes = useQuery(
    {
      queryKey: routineInvestigationKeys.workflows(key, sessionId),
      queryFn: async () => (await investigationWorkflows(teamId, userId, sessionId!)) ?? null,
      enabled: Boolean(sessionId),
    },
    queryClient,
  )
  const [selected, select] = useState<string>()
  const available = recipes.isSuccess ? recipes.data : undefined
  const workflows = available?.workflows ?? []
  const choice =
    workflows.find((row) => row.id === selected) ??
    (workflows.length === 1 ? workflows[0] : undefined)
  const sending = useRef(false)
  const start = useMutation(
    {
      mutationFn: async () => {
        const projectId = available?.projectId

        if (!triggerId || configRevision === undefined || !choice || !projectId) return
        await startWorkflowRun(teamId, projectId, choice.id, {
          automationId: triggerId,
          automationRevision: configRevision,
          expectedRevision: choice.revision,
        })

        return projectId
      },
      onSuccess: async (projectId) => {
        if (!projectId) return
        await refreshWorkflows(teamId, userId, projectId)
        onClose()
        openWorkflowsPage(teamId, projectId)
      },
      onError: (error: unknown) => {
        notifyWorkflowError(error, t('Could not start a run'))
        void notice.refetch()
      },
      onSettled: () => {
        sending.current = false
      },
    },
    queryClient,
  )
  const investigate = () => {
    if (!current || !recipes.isSuccess || !choice || sending.current) return
    sending.current = true
    start.mutate()
  }
  const date = trigger?.autoPausedAt ?? trigger?.executionAuthorizationCheckedAt ?? item.at

  return (
    <Modal
      open
      title={trigger?.name ?? item.title}
      width={480}
      onClose={onClose}
      footer={
        <ModalFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('Close')}
          </Button>
          {current && workflows.length > 0 && (
            <Button
              type="button"
              disabled={!choice || start.isPending || recipes.isFetching}
              onClick={investigate}
            >
              {start.isPending ? t('Starting…') : t('Find the cause')}
            </Button>
          )}
        </ModalFooter>
      }
    >
      <ModalBody className="flex flex-col gap-2 text-[13px]">
        {notice.isFetching && <p role="status">{t('Loading…')}</p>}
        {notice.isError && (
          <LoadFailed
            message={t('Could not load your automations.')}
            onRetry={() => void notice.refetch()}
          />
        )}
        {notice.isSuccess && !trigger && (
          <p>
            {t(
              'This trigger is no longer available. It was deleted, or you no longer have access.',
            )}
          </p>
        )}
        {trigger && !current && !notice.isFetching && (
          <p>
            {trigger.enabled
              ? t('The automation is on. The next run shows whether it is fixed.')
              : t('The automation changed. Review what is shown and decide again.')}
          </p>
        )}
        {current && (
          <>
            <p>{t('Stopped on {date}', { date: runDateLabel(date) })}</p>
            {(trigger.autoPauseReason ?? trigger.executionAuthorizationError) && (
              <p className="break-words" dir="auto">
                {trigger.autoPauseReason ?? trigger.executionAuthorizationError}
              </p>
            )}
            {recipes.isLoading && sessionId && <p role="status">{t('Loading…')}</p>}
            {recipes.isError && (
              <LoadFailed
                message={t('Could not load the workflows.')}
                onRetry={() => void recipes.refetch()}
              />
            )}
            {workflows.length > 0 && (
              <p>{t('The Bot looks for the cause first. Nothing changes until you approve.')}</p>
            )}
            {workflows.length > 1 && (
              <AppSelect
                ariaLabel={t('Workflow')}
                value={choice?.id ?? ''}
                onValueChange={select}
                options={workflows.map(({ id, name }) => ({ value: id, label: name }))}
              />
            )}
            {workflows.length === 1 && <p>{workflows[0]?.name}</p>}
          </>
        )}
      </ModalBody>
    </Modal>
  )
}
