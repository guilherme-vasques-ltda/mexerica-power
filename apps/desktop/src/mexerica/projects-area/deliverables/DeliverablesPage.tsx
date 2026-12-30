import { useQuery } from '@tanstack/react-query'
import { FileText, Plus } from 'lucide-react'
import { useState } from 'react'

import { EmptyState } from '../../../components/EmptyState'
import { Button } from '../../../components/ui/button'
import { AppSelect } from '../../../components/ui/select'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { useTeamMembers } from '../../../lib/bindingAccess'
import { queryClient } from '../../../lib/query/client'
import { LoadFailed } from '../../../views/settings/shared'
import { useProjectPageHome } from '../../projects/page-home'
import { ProjectPageFrame } from '../../projects/PageFrame'
import { openProjectPage } from '../../projects/project-page'
import { useServerProject } from '../../projects/queries'

import { useTeamConversations } from '../useTeamConversations'

import { ApprovedPackage } from './ApprovedPackage'
import { isDeliverableMissing } from './client'
import { CreateDeliverable } from './CreateDeliverable'
import { DeliverablesDraft } from './DeliverablesDraft'
import { DeliverablesNoResults } from './DeliverablesNoResults'
import { DeliverablesSearch } from './DeliverablesSearch'
import { DeliverablesSkeleton } from './DeliverablesSkeleton'
import { DeliverablesZipBar } from './DeliverablesZipBar'
import { DeliverableTrashButton } from './DeliverableTrash'
import { DeliverableTree } from './DeliverableTree'
import { DeliverableSummaryAction } from './DeliverySummary'
import { downloadDeliverablesZip } from './downloadZip'
import { authorName, kindOptions, statusOptions } from './labels'
import { useDeliverableReviewEnabled } from './listPreference'
import { deliverableAgentNames, searchDeliverables } from './listSearch'
import {
  clearGroupDeliverablesFilter,
  groupDeliverablesFilter,
  openDeliverablesPage,
} from './navigation'
import { deliverablesListQuery, useDeliverablesEnabled } from './queries'

import type {
  DeliverableFilter,
  DeliverableKind,
  DeliverableStatus,
  DeliverableSummary,
} from './contract'

/** A project's deliverables page: folders, type and status filters, and a way to add one. */
export function DeliverablesPage({ teamId, projectId }: { teamId: string; projectId: string }) {
  const enabled = useDeliverablesEnabled(teamId)
  const userId = useCurrentUser()?.id ?? ''
  const { area, onClose } = useProjectPageHome(teamId)
  const { project } = useServerProject(teamId, projectId)
  const members = useTeamMembers(teamId)
  const review = useDeliverableReviewEnabled()
  const [search, setSearch] = useState('')
  const [kind, setKind] = useState('')
  const [status, setStatus] = useState('')
  const [creating, setCreating] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [busy, setBusy] = useState<'selected' | 'all' | null>(null)
  const [groupFilter, setGroupFilter] = useState(() => groupDeliverablesFilter(teamId, projectId))
  const filter: DeliverableFilter = {
    ...(kind ? { kind: kind as DeliverableKind } : {}),
    ...(status ? { status: status as DeliverableStatus } : {}),
  }
  const list = useQuery(
    {
      ...deliverablesListQuery(teamId, userId, projectId, filter),
      enabled: enabled && Boolean(userId) && !creating,
    },
    queryClient,
  )
  const all = list.data ?? []
  const inGroup = groupFilter
    ? all.filter(
        (item) => item.source.sessionId && groupFilter.sessionIds.includes(item.source.sessionId),
      )
    : all
  const sessions = useTeamConversations(teamId, review && list.isSuccess)
  const agentNames = deliverableAgentNames(review ? sessions : undefined)
  const authorOf = (item: DeliverableSummary) =>
    authorName(item.source, userId, members, agentNames)
  const visible = review ? searchDeliverables(inGroup, search, authorOf) : inGroup
  const filterActive = Boolean(kind || status || (review && search.trim()))
  const selectedVisible = visible.filter((item) => selected.has(item.id))
  const zipName = `${project?.name ?? t('Deliverables')}.zip`
  const isEmptyFirstUse = list.isSuccess && all.length === 0 && !filterActive && !groupFilter
  const denied = isDeliverableMissing(list.error)
  const selectMany = (ids: string[], on: boolean) => {
    setSelected((current) => {
      const next = new Set(current)

      for (const id of ids) {
        if (on) next.add(id)
        else next.delete(id)
      }

      return next
    })
  }
  const runZip = async (mode: 'selected' | 'all', targets: DeliverableSummary[]) => {
    if (busy) return
    setBusy(mode)
    try {
      await downloadDeliverablesZip({ teamId, projectId, zipName, targets, mode })
    } finally {
      setBusy(null)
    }
  }

  const trail = [
    ...(project ? [{ label: project.name, go: () => openProjectPage(teamId, projectId) }] : []),
    { label: t('Deliverables') },
  ]

  if (!enabled)
    return (
      <ProjectPageFrame area={area} onClose={onClose} trail={trail}>
        <p className="text-[13px] text-secondary">
          {t('Deliverables are not available on this server yet.')}
        </p>
      </ProjectPageFrame>
    )

  if (creating)
    return (
      <ProjectPageFrame
        area={area}
        onClose={onClose}
        trail={[
          ...(project
            ? [{ label: project.name, go: () => openProjectPage(teamId, projectId) }]
            : []),
          { label: t('Deliverables'), go: () => setCreating(false) },
          { label: t('New deliverable') },
        ]}
      >
        <CreateDeliverable
          teamId={teamId}
          projectId={projectId}
          userId={userId}
          onCancel={() => setCreating(false)}
          onCreated={(item) => openDeliverablesPage(teamId, projectId, item.id)}
        />
      </ProjectPageFrame>
    )

  return (
    <ProjectPageFrame area={area} onClose={onClose} trail={trail}>
      <header className="mb-5 flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <h1 className="text-[22px] font-semibold text-main">{t('Deliverables')}</h1>
          <p className="text-[13px] text-secondary">
            {t('Plans, specifications and summaries the Bots and people leave in this project.')}
          </p>
        </div>
        {!denied && <DeliverableTrashButton teamId={teamId} projectId={projectId} />}
        {!isEmptyFirstUse && !denied && (
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus className="size-3.5" aria-hidden />
            {t('New deliverable')}
          </Button>
        )}
      </header>
      {groupFilter && (
        <p
          role="status"
          className="mb-3 flex flex-wrap items-center gap-2 text-[12.5px] text-secondary"
        >
          {t('Showing deliverables from {group}', {
            group: groupFilter.groupName ?? t('this group'),
          })}
          <Button
            size="xs"
            variant="ghost"
            onClick={() => {
              clearGroupDeliverablesFilter()
              setGroupFilter(null)
            }}
          >
            {t('View all')}
          </Button>
        </p>
      )}
      {!denied &&
        !isEmptyFirstUse &&
        (list.isLoading || all.length > 0 || filterActive || groupFilter) && (
          <div className="mb-4 flex flex-wrap items-center gap-2">
            {review && <DeliverablesSearch search={search} change={setSearch} />}
            <AppSelect
              size="sm"
              className="w-[170px]"
              value={kind}
              ariaLabel={t('Type')}
              options={[{ value: '', label: t('All types') }, ...kindOptions()]}
              onValueChange={setKind}
            />
            <AppSelect
              size="sm"
              className="w-[170px]"
              value={status}
              ariaLabel={t('Status|deliverable')}
              options={[{ value: '', label: t('All statuses|deliverable') }, ...statusOptions()]}
              onValueChange={setStatus}
            />
            {list.isSuccess && visible.length > 0 && (
              <ApprovedPackage
                key={JSON.stringify([teamId, userId, projectId])}
                teamId={teamId}
                projectId={projectId}
                items={visible}
                zipName={zipName}
              />
            )}
            {review && list.isSuccess && selectedVisible.length > 0 && (
              <DeliverablesDraft
                key={JSON.stringify([
                  teamId,
                  userId,
                  projectId,
                  selectedVisible.map(({ id }) => id),
                ])}
                teamId={teamId}
                projectId={projectId}
                userId={userId}
                items={selectedVisible}
                sessions={sessions}
                onRefresh={() => void list.refetch()}
              />
            )}
            {(list.isLoading || list.isSuccess) && (
              <div className="sm:ms-auto">
                <DeliverablesZipBar
                  selectedCount={selectedVisible.length}
                  totalCount={list.isSuccess ? visible.length : 0}
                  busy={busy}
                  onDownloadSelected={() => void runZip('selected', selectedVisible)}
                  onDownloadAll={() => void runZip('all', visible)}
                  onClearSelection={() => setSelected(new Set())}
                />
              </div>
            )}
          </div>
        )}
      {list.isLoading && <DeliverablesSkeleton />}
      {denied && (
        <p role="alert" className="text-[13px] text-secondary">
          {t('You do not have access to this project.')}
        </p>
      )}
      {list.isError && !denied && (
        <LoadFailed
          message={t('Could not load the deliverables.')}
          onRetry={() => void list.refetch()}
        />
      )}
      {list.isSuccess && isEmptyFirstUse && (
        <div className="flex min-h-[320px] flex-col">
          <EmptyState
            icon={FileText}
            title={t('No deliverables in this project yet.')}
            description={t('Create the first one or ask a Bot.')}
            primaryAction={{
              label: t('New deliverable'),
              icon: Plus,
              onClick: () => setCreating(true),
            }}
          />
        </div>
      )}
      {list.isSuccess && !isEmptyFirstUse && visible.length === 0 && (
        <DeliverablesNoResults
          emptyGroup={Boolean(groupFilter && inGroup.length === 0)}
          clear={() => {
            setSearch('')
            setKind('')
            setStatus('')
          }}
        />
      )}
      {list.isSuccess && visible.length > 0 && (
        <DeliverableTree
          items={visible}
          authorOf={authorOf}
          selected={selected}
          onSelect={selectMany}
          onOpen={(id) => openDeliverablesPage(teamId, projectId, id)}
          actionFor={(item) => <DeliverableSummaryAction teamId={teamId} item={item} />}
        />
      )}
    </ProjectPageFrame>
  )
}
