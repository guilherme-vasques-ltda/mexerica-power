import { useQuery } from '@tanstack/react-query'
import { Plus, TriangleAlert, Workflow } from 'lucide-react'
import { useState } from 'react'

import { EmptyState } from '../../../components/EmptyState'
import { fieldClass } from '../../../components/ui/input-group'
import { Button } from '../../../components/ui/button'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { LoadFailed } from '../../../views/settings/shared'
import { useProjectPageHome } from '../../projects/page-home'
import { ProjectPageFrame } from '../../projects/PageFrame'
import { openProjectPage } from '../../projects/project-page'
import { useServerProject } from '../../projects/queries'
import { useTeamConversations } from '../useTeamConversations'

import { isWorkflowAccessDenied } from './client'
import { isWorkflowId } from './contract'
import { NewWorkflowModal } from './NewWorkflowModal'
import { useWorkflowsEnabled, workflowsListQuery } from './queries'
import { WorkflowDraftModal } from './WorkflowDraftModal'
import { useWorkflowRunTarget } from './useWorkflowRunTarget'
import { WorkflowCard } from './WorkflowCard'

import type { AgentConversation } from '../../../api/agent-types'
import type { WorkflowList } from './model'
import type { UseQueryResult } from '@tanstack/react-query'

/** A project's workflows page: the workflow cards, their open runs, recent runs and New workflow. */
export function WorkflowsPage({
  teamId,
  projectId,
  runId,
}: {
  teamId: string
  projectId: string
  runId?: string
}) {
  const enabled = useWorkflowsEnabled(teamId)
  const userId = useCurrentUser()?.id ?? ''
  const { area, onClose } = useProjectPageHome(teamId)
  const { project } = useServerProject(teamId, projectId)
  const [creating, setCreating] = useState<'template' | 'draft' | null>(null)
  const runTarget = isWorkflowId(runId) ? runId : undefined
  const list = useQuery(
    {
      ...workflowsListQuery(teamId, userId, projectId),
      enabled: enabled && Boolean(userId),
      ...(runTarget ? { refetchOnMount: 'always' as const } : {}),
    },
    queryClient,
  )
  const denied = isWorkflowAccessDenied(list.error)
  const checkingTarget = Boolean(runTarget) && list.isFetching && !list.isFetchedAfterMount
  const data = list.isSuccess && !denied && !checkingTarget ? list.data : undefined
  const hasWorkflows = (data?.workflows.length ?? 0) > 0
  const empty = data !== undefined && !hasWorkflows && data.unreadableWorkflows === 0
  const { selectedId, reveal } = useWorkflowRunTarget(data, projectId, runTarget)
  const sessions = useTeamConversations(teamId, enabled && hasWorkflows)
  const trail = [
    ...(project ? [{ label: project.name, go: () => openProjectPage(teamId, projectId) }] : []),
    { label: t('Workflows') },
  ]

  if (!enabled)
    return (
      <ProjectPageFrame area={area} onClose={onClose} trail={trail}>
        <p className="text-[13px] text-secondary">
          {t('Workflows are not available on this server yet.')}
        </p>
      </ProjectPageFrame>
    )

  const openCreate = () => setCreating('template')

  return (
    <ProjectPageFrame area={area} onClose={onClose} trail={trail}>
      <WorkflowsHeader canCreate={hasWorkflows} onCreate={openCreate} />
      {data?.library?.canEdit && (
        <Button size="sm" variant="secondary" className="mb-3" onClick={() => setCreating('draft')}>
          <Plus className="size-3.5" aria-hidden />
          {t('New draft')}
        </Button>
      )}
      {runTarget && data && !list.isFetching && !selectedId && (
        <p role="status" className="mb-4 text-[13px] text-secondary">
          {t('This run is no longer available.')}
        </p>
      )}
      {checkingTarget ? (
        <WorkflowsSkeleton />
      ) : (
        <WorkflowsBody
          teamId={teamId}
          userId={userId}
          projectId={projectId}
          list={list}
          sessions={sessions}
          denied={denied}
          empty={empty}
          selectedId={selectedId}
          reveal={reveal}
          onCreate={openCreate}
        />
      )}
      {creating === 'template' && (empty || hasWorkflows) && (
        <NewWorkflowModal
          teamId={teamId}
          userId={userId}
          projectId={projectId}
          onClose={() => setCreating(null)}
        />
      )}
      {creating === 'draft' && data?.library?.canEdit && (
        <WorkflowDraftModal
          teamId={teamId}
          userId={userId}
          projectId={projectId}
          onClose={() => setCreating(null)}
        />
      )}
    </ProjectPageFrame>
  )
}

function WorkflowsHeader({ canCreate, onCreate }: { canCreate: boolean; onCreate: () => void }) {
  return (
    <header className="mb-5 flex flex-wrap items-start gap-3">
      <div className="min-w-0 grow basis-56 space-y-1">
        <h1 className="text-[22px] font-semibold text-main">{t('Workflows')}</h1>
        <p className="text-[13px] text-secondary">
          {t('Sequences of steps a Bot runs in this project, with your approval when needed.')}
        </p>
      </div>
      {canCreate && (
        <Button size="sm" variant="secondary" onClick={onCreate}>
          <Plus className="size-3.5" aria-hidden />
          {t('New workflow')}
        </Button>
      )}
    </header>
  )
}

function WorkflowsBody({
  teamId,
  userId,
  projectId,
  list,
  sessions,
  denied,
  empty,
  selectedId,
  reveal,
  onCreate,
}: {
  teamId: string
  userId: string
  projectId: string
  list: UseQueryResult<WorkflowList>
  sessions?: AgentConversation[]
  denied: boolean
  empty: boolean
  selectedId?: string
  reveal: (row: HTMLLIElement | null) => void
  onCreate: () => void
}) {
  const [search, setSearch] = useState('')

  if (denied)
    return (
      <p role="alert" className="text-[13px] text-secondary">
        {t('You do not have access to this project.')}
      </p>
    )
  if (list.isError)
    return (
      <LoadFailed
        message={t('Could not load the workflows.')}
        onRetry={() => void list.refetch()}
      />
    )
  if (list.isLoading) return <WorkflowsSkeleton />
  if (!list.isSuccess) return null
  if (empty)
    return (
      <div className="flex min-h-[320px] flex-col">
        <EmptyState
          icon={Workflow}
          title={t('No workflows in this project yet.')}
          description={t('Create one from a template and pick the Bot conversation that runs it.')}
          primaryAction={{
            label: t('New workflow'),
            icon: Plus,
            onClick: onCreate,
          }}
        />
      </div>
    )

  const { workflows, runs, unreadableWorkflows } = list.data
  const match = list.data.library ? search.trim().toLocaleLowerCase() : ''
  const shown = workflows.filter((workflow) => workflow.name.toLocaleLowerCase().includes(match))

  return (
    <div className="space-y-4">
      {unreadableWorkflows > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex min-w-0 items-start gap-2">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-status-warning" aria-hidden />
            <p role="status" className="text-[13px] text-secondary">
              {unreadableWorkflows === 1
                ? t('Could not load 1 workflow.')
                : t('Could not load {count} workflows.', { count: unreadableWorkflows })}
            </p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            disabled={list.isFetching}
            onClick={() => void list.refetch({ cancelRefetch: false })}
          >
            {t('Try again')}
          </Button>
        </div>
      )}
      {list.data?.library && (
        <input
          type="search"
          className={`${fieldClass} h-9 w-full px-3`}
          aria-label={t('Search')}
          placeholder={t('Search')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      )}
      {!!match && !shown.length && (
        <p role="status" className="text-[13px] text-secondary">
          {t('No results')}
        </p>
      )}
      {shown.map((workflow) => (
        <WorkflowCard
          key={workflow.id}
          teamId={teamId}
          userId={userId}
          projectId={projectId}
          workflow={workflow}
          library={list.data?.library}
          runs={runs.filter((run) => run.workflowId === workflow.id)}
          selectedId={selectedId}
          reveal={reveal}
          conversationTitle={sessions?.find((row) => row.sessionId === workflow.sessionId)?.title}
        />
      ))}
    </div>
  )
}

function WorkflowsSkeleton() {
  return (
    <div role="status" className="animate-pulse space-y-4 motion-reduce:animate-none">
      <span className="sr-only">{t('Loading…')}</span>
      {[0, 1].map((card) => (
        <div key={card} className="space-y-4 rounded-xl border border-line-control px-4 py-3">
          <div className="flex items-start gap-3">
            <div className="flex-1 space-y-2">
              <div className="h-3.5 w-2/5 rounded bg-surface-muted" />
              <div className="h-3 w-1/3 rounded bg-surface-muted" />
            </div>
            <div className="h-8 w-24 rounded bg-surface-muted" />
          </div>
          <div className="space-y-2 border-t border-line-control/60 pt-3">
            <div className="h-3 w-1/4 rounded bg-surface-muted" />
            <div className="h-3 w-2/5 rounded bg-surface-muted" />
          </div>
        </div>
      ))}
    </div>
  )
}
