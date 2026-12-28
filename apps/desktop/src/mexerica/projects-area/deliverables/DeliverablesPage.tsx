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

import { ApprovedPackage } from './ApprovedPackage'
import { isDeliverableMissing } from './client'
import { CreateDeliverable } from './CreateDeliverable'
import { DeliverablesZipBar } from './DeliverablesZipBar'
import { DeliverableTrashButton } from './DeliverableTrash'
import { DeliverableTree } from './DeliverableTree'
import { DeliverableSummaryAction } from './DeliverySummary'
import { downloadDeliverablesZip } from './downloadZip'
import { kindOptions, statusOptions } from './labels'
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
  const visible = groupFilter
    ? all.filter(
        (item) => item.source.sessionId && groupFilter.sessionIds.includes(item.source.sessionId),
      )
    : all
  const filterActive = Boolean(kind || status)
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
            {(list.isLoading || list.isSuccess) && (
              <div className="sm:ml-auto">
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
      {list.isSuccess &&
        !isEmptyFirstUse &&
        visible.length === 0 &&
        (groupFilter ? (
          <p role="status" className="text-[13px] text-secondary">
            {t('No deliverables from this group.')}
          </p>
        ) : (
          <p role="status" className="flex flex-wrap items-center gap-2 text-[13px] text-secondary">
            {t('No deliverables match these filters.')}
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                setKind('')
                setStatus('')
              }}
            >
              {t('Clear filters')}
            </Button>
          </p>
        ))}
      {list.isSuccess && visible.length > 0 && (
        <DeliverableTree
          items={visible}
          currentUserId={userId}
          members={members}
          selected={selected}
          onSelect={selectMany}
          onOpen={(id) => openDeliverablesPage(teamId, projectId, id)}
          actionFor={(item) => <DeliverableSummaryAction teamId={teamId} item={item} />}
        />
      )}
    </ProjectPageFrame>
  )
}

function DeliverablesSkeleton() {
  return (
    <div role="status" className="animate-pulse space-y-6 motion-reduce:animate-none">
      <span className="sr-only">{t('Loading…')}</span>
      {[0, 1].map((section) => (
        <div key={section} className="space-y-2">
          <div className="h-3.5 w-28 rounded bg-surface-muted" />
          <div className="overflow-hidden rounded-xl border border-line-control">
            {[0, 1, 2].map((row) => (
              <div key={row} className="flex items-center gap-3 px-4 py-3">
                <div className="size-4 rounded bg-surface-muted" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-2/5 rounded bg-surface-muted" />
                  <div className="h-3 w-1/4 rounded bg-surface-muted" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
