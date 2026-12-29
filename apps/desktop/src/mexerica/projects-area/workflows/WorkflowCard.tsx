import { useMutation } from '@tanstack/react-query'
import { Loader2, MessageSquare, MoreHorizontal, Play, Trash2 } from 'lucide-react'
import { useId, useState } from 'react'

import { AppAlertDialog } from '../../../components/ui/alert-dialog'
import { Button } from '../../../components/ui/button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../../components/ui/menu'
import { Switch } from '../../../components/ui/Switch'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'

import { removeWorkflow, setWorkflowEnabled, startWorkflowRun } from './client'
import { notifyWorkflowError } from './errors'
import { orderRuns } from './labels'
import { refreshWorkflows, rereadWorkflows } from './queries'
import { repairsAutomation } from './repair'
import { RunCard } from './RunCard'
import { StartConfirmationModal } from './StartConfirmationModal'
import { StartRepairModal } from './StartRepairModal'

import type { Workflow, WorkflowRun } from './contract'

/** One workflow card: its name and Bot conversation, switch, start, remove and its runs. */
export function WorkflowCard({
  teamId,
  userId,
  projectId,
  workflow,
  runs,
  conversationTitle,
}: {
  teamId: string
  userId: string
  projectId: string
  workflow: Workflow
  runs: readonly WorkflowRun[]
  conversationTitle?: string
}) {
  const titleId = useId()
  const [removing, setRemoving] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const refresh = () => refreshWorkflows(teamId, userId, projectId)
  const toggle = useMutation(
    {
      mutationFn: (enabled: boolean) => setWorkflowEnabled(teamId, projectId, workflow.id, enabled),
      onSuccess: refresh,
      onError: (error: unknown) => notifyWorkflowError(error, t('Could not change the workflow')),
    },
    queryClient,
  )
  const start = useMutation(
    {
      mutationFn: (options: { automationId?: string; confirmationRequest?: string }) =>
        startWorkflowRun(teamId, projectId, workflow.id, options),
      onSuccess: async () => {
        setChoosing(false)
        await refresh()
      },
      // The run may have started with its answer lost: the button waits for the list that shows it.
      onError: async (error: unknown, { confirmationRequest }) => {
        notifyWorkflowError(error, t('Could not start a run'), confirmationRequest !== undefined)
        const list = await rereadWorkflows(teamId, userId, projectId)
        const known = new Set(runs.map((run) => run.id))

        if (
          list?.runs.some(
            (run) =>
              run.workflowId === workflow.id &&
              !known.has(run.id) &&
              (confirmationRequest === undefined ||
                run.confirmationRequest === confirmationRequest),
          )
        )
          setChoosing(false)
      },
    },
    queryClient,
  )
  const remove = useMutation(
    {
      mutationFn: () => removeWorkflow(teamId, projectId, workflow.id),
      onSuccess: refresh,
      onError: (error: unknown) => notifyWorkflowError(error, t('Could not remove the workflow')),
    },
    queryClient,
  )
  const repairs = repairsAutomation(workflow.stages)
  const waitsForConfirmation = workflow.stages.some((stage) => stage.kind === 'confirmation_wait')
  const someoneElses = repairs && workflow.createdBy !== userId
  const ordered = orderRuns(runs)
  const toggleBusy = toggle.isPending || start.isPending || remove.isPending
  const conversation = conversationTitle ?? t('Bot conversation unavailable')

  return (
    <>
      <article
        aria-labelledby={titleId}
        className="overflow-hidden rounded-xl border border-line-control bg-surface-raised"
      >
        <div className="flex flex-wrap items-start gap-3 px-4 py-3">
          <div className="min-w-0 grow basis-56 space-y-1">
            <h2 id={titleId} className="break-words text-[14px] font-semibold text-main">
              {workflow.name}
            </h2>
            <p className="flex min-w-0 items-center gap-1.5 text-[12px] text-tertiary">
              <MessageSquare className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate">
                {t('Bot conversation: {name}', { name: conversation })}
              </span>
            </p>
            {someoneElses && (
              <p className="text-[12px] text-tertiary">
                {t('Only the person who created this workflow can start it.')}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5">
              <Switch
                checked={workflow.enabled}
                disabled={toggleBusy}
                label={t('Turn {name} on or off', { name: workflow.name })}
                onChange={(enabled) => toggle.mutate(enabled)}
              />
              <span className="text-[12px] text-secondary">
                {workflow.enabled ? t('On|workflow') : t('Off|workflow')}
              </span>
            </span>
            <Button
              size="sm"
              variant="secondary"
              disabled={!workflow.enabled || start.isPending || someoneElses}
              onClick={() =>
                repairs || waitsForConfirmation ? setChoosing(true) : start.mutate({})
              }
            >
              {start.isPending ? (
                <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
              ) : (
                <Play className="size-3.5" aria-hidden />
              )}
              {start.isPending ? t('Starting…') : t('Start run')}
            </Button>
            <Menu>
              <MenuTrigger
                render={
                  <Button variant="ghost" size="icon-sm" aria-label={t('Workflow actions')} />
                }
              >
                <MoreHorizontal className="size-4" aria-hidden />
              </MenuTrigger>
              <MenuContent align="end">
                <MenuItem
                  destructive
                  icon={<Trash2 className="size-3.5" />}
                  onClick={() => setRemoving(true)}
                >
                  {t('Remove')}
                </MenuItem>
              </MenuContent>
            </Menu>
          </div>
        </div>
        {ordered.length > 0 && (
          <div className="border-t border-line-control/60 px-4 py-3">
            <ul className="divide-y divide-line-control/60">
              {ordered.map((run) => (
                <li key={run.id} className="py-3 first:pt-0 last:pb-0">
                  <RunCard
                    teamId={teamId}
                    userId={userId}
                    projectId={projectId}
                    workflow={workflow}
                    run={run}
                  />
                </li>
              ))}
            </ul>
          </div>
        )}
      </article>
      {choosing && repairs && (
        <StartRepairModal
          teamId={teamId}
          userId={userId}
          projectId={projectId}
          starting={start.isPending}
          onStart={(automationId) => start.mutate({ automationId })}
          onClose={() => setChoosing(false)}
        />
      )}
      {choosing && !repairs && waitsForConfirmation && (
        <StartConfirmationModal
          starting={start.isPending}
          onStart={(confirmationRequest) => start.mutate({ confirmationRequest })}
          onClose={() => setChoosing(false)}
        />
      )}
      <RemoveDialog
        workflow={workflow}
        open={removing}
        onConfirm={async () => {
          await remove.mutateAsync().catch(() => null)
        }}
        onClose={() => setRemoving(false)}
      />
    </>
  )
}

function RemoveDialog({
  workflow,
  open,
  onConfirm,
  onClose,
}: {
  workflow: Workflow
  open: boolean
  onConfirm: () => Promise<void>
  onClose: () => void
}) {
  return (
    <AppAlertDialog
      open={open}
      destructive
      title={t('Remove “{name}”?', { name: workflow.name })}
      description={t('The workflow is removed. This cannot be undone.')}
      confirmLabel={t('Remove workflow')}
      onConfirm={onConfirm}
      onClose={onClose}
    />
  )
}
