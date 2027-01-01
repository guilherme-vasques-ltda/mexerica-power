import { useMutation, useQuery } from '@tanstack/react-query'
import { History } from 'lucide-react'
import { useState } from 'react'

import { ConfirmDialog } from '../../../components/ConfirmDialog'
import { Button } from '../../../components/ui/button'
import { toast } from '../../../components/ui/toast'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { useTeamMembers } from '../../../lib/bindingAccess'
import { queryClient } from '../../../lib/query/client'
import { LoadFailed } from '../../../views/settings/shared'
import { VersionDiff } from '../../text-compare/VersionDiff'

import { useCapability } from '../../projects/queries'
import { Approval, VersionList } from './VersionApproval'
import { isDeliverableConflict, isDeliverableForbidden, isDeliverableMissing } from './client'
import { CorrectionsButton } from './CorrectionParts'
import { DeliverableMissing, DeliverableSkeleton } from './DeliverableParts'
import { DeliverableSubpage } from './DeliverableSubpage'
import { DeliverableSummaryAction } from './DeliverySummary'
import { listVersions, readVersion, restoreVersion } from './history'
import { authorName } from './labels'
import { openDeliverablesPage } from './navigation'
import { ShortcutButton } from './ShortcutButton'
import {
  deliverableKeys,
  deliverableQuery,
  refreshDeliverables,
  useDeliverableHistoryEnabled,
} from './queries'

import type { Deliverable } from './contract'
import type { DeliverableVersion } from './history'

/** The actions beside a deliverable's header: the delivery summary and, where the server keeps
 *  them, the way to its version history. */
export function DeliverableActions({ teamId, item }: { teamId: string; item: Deliverable }) {
  const enabled = useDeliverableHistoryEnabled(teamId)

  return (
    <>
      <DeliverableSummaryAction teamId={teamId} item={item} size="sm" />
      <ShortcutButton teamId={teamId} projectId={item.projectId} deliverableId={item.id} />
      <CorrectionsButton teamId={teamId} item={item} />
      {enabled && (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => openDeliverablesPage(teamId, item.projectId, item.id, 'history')}
        >
          <History className="size-3.5" aria-hidden />
          {t('Version history')}
        </Button>
      )}
    </>
  )
}

/** A deliverable's version history as its own page: the versions, what changed from one to the
 *  current text, and restoring it on top. */
export function DeliverableHistoryPage({
  teamId,
  projectId,
  deliverableId,
  onOpenConversation,
}: {
  teamId: string
  projectId: string
  deliverableId: string
  onOpenConversation: (sessionId: string) => void
}) {
  const userId = useCurrentUser()?.id ?? ''
  const query = useQuery(
    { ...deliverableQuery(teamId, userId, projectId, deliverableId), enabled: Boolean(userId) },
    queryClient,
  )
  const item = query.data
  const page = { teamId, projectId, label: t('Version history'), wide: true }

  if (item)
    return (
      <DeliverableSubpage {...page} item={item}>
        <VersionHistory teamId={teamId} item={item} onOpenConversation={onOpenConversation} />
      </DeliverableSubpage>
    )

  return (
    <DeliverableSubpage {...page}>
      {query.isError ? (
        <HistoryUnavailable
          error={query.error}
          onBack={() => openDeliverablesPage(teamId, projectId)}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <DeliverableSkeleton />
      )}
    </DeliverableSubpage>
  )
}

function HistoryUnavailable({
  error,
  onBack,
  onRetry,
}: {
  error: unknown
  onBack: () => void
  onRetry: () => void
}) {
  if (isDeliverableMissing(error)) return <DeliverableMissing onBack={onBack} />

  return <LoadFailed message={t('Could not load this deliverable.')} onRetry={onRetry} />
}

function restoreFailed(error: unknown) {
  if (isDeliverableConflict(error))
    toast.error(t('This deliverable changed elsewhere. Close and open it again.'))
  else if (isDeliverableForbidden(error)) toast.error(t('You cannot change this deliverable.'))
  else toast.apiError(t('Could not restore this version'), error)
}

function VersionHistory({
  teamId,
  item,
  onOpenConversation,
}: {
  teamId: string
  item: Deliverable
  onOpenConversation: (sessionId: string) => void
}) {
  const userId = useCurrentUser()?.id ?? ''
  const members = useTeamMembers(teamId)
  const [picked, setPicked] = useState<number | null>(null)
  const keys = deliverableKeys.versions(teamId, userId, item.projectId, item.id)
  const versions = useQuery(
    { queryKey: keys, queryFn: () => listVersions(teamId, item.projectId, item.id) },
    queryClient,
  )
  const approvals = useCapability(teamId, 'deliverableApprovals')
  const earlier = (versions.data ?? []).filter((row) => row.revision !== item.revision)
  const chosen =
    picked ??
    earlier.at(0)?.revision ??
    (approvals ? (versions.data?.at(0)?.revision ?? null) : null)
  const version = useQuery(
    {
      queryKey: [...keys, chosen],
      queryFn: () => readVersion(teamId, item.projectId, item.id, chosen ?? 0),
      enabled: chosen !== null,
    },
    queryClient,
  )
  const restore = useMutation(
    {
      mutationFn: (revision: number) =>
        restoreVersion(teamId, item.projectId, item.id, revision, item.revision),
      onSuccess: async (saved, revision) => {
        queryClient.setQueryData(
          deliverableKeys.one(teamId, userId, item.projectId, item.id),
          saved,
        )
        await queryClient.invalidateQueries({ queryKey: keys })
        void refreshDeliverables(teamId, userId, item.projectId)
        toast.success(t('Version {n} restored', { n: revision }))
        openDeliverablesPage(teamId, item.projectId, item.id)
      },
      onError: restoreFailed,
    },
    queryClient,
  )
  const who = (row: DeliverableVersion) => authorName(row.author, userId, members)
  const shown = version.data

  return (
    <div className="flex flex-col gap-5 text-sm text-main md:flex-row">
      <VersionList
        approvals={approvals}
        rows={versions.data ?? []}
        current={item.revision}
        chosen={chosen}
        who={who}
        onPick={setPicked}
        onOpenConversation={onOpenConversation}
      />
      <section className="min-w-0 flex-1 space-y-3">
        {versions.isLoading && <p role="status">{t('Loading…')}</p>}
        {versions.isError && <p className="text-error">{t('Could not load the history')}</p>}
        {versions.data && !earlier.length && (
          <p className="text-secondary">{t('No earlier versions')}</p>
        )}
        {version.isError && <p className="text-error">{t('Could not load this version')}</p>}
        {shown && !version.isError && approvals && (
          <Approval teamId={teamId} item={item} version={shown} />
        )}
        {shown && !version.isError && shown.revision !== item.revision && (
          <VersionCompare
            key={shown.revision}
            shown={shown}
            item={item}
            pending={restore.isPending}
            onRestore={() => restore.mutate(shown.revision)}
          />
        )}
      </section>
    </div>
  )
}

function VersionCompare({
  shown,
  item,
  pending,
  onRestore,
}: {
  shown: DeliverableVersion
  item: Deliverable
  pending: boolean
  onRestore: () => void
}) {
  const [confirming, setConfirming] = useState(false)

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[13px] font-medium text-secondary">
          {t('What changed from version {n} to the current version', { n: shown.revision })}
        </h2>
        {item.canManage && (
          <Button size="sm" disabled={pending} onClick={() => setConfirming(true)}>
            {t('Restore version')}
          </Button>
        )}
      </div>
      <VersionDiff
        before={{ title: shown.title, content: shown.content ?? '' }}
        after={{ title: item.title, content: item.content }}
      />
      <ConfirmDialog
        open={confirming}
        title={t('Restore version {n}?', { n: shown.revision })}
        description={t(
          'The title and text of that version come back as a new version. The current one stays in the history, and the status, folder and link do not change.',
        )}
        confirmLabel={t('Restore')}
        onClose={() => setConfirming(false)}
        onConfirm={onRestore}
      />
    </>
  )
}
