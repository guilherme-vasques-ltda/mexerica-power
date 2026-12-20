import { useMutation, useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { History, MessageSquare } from 'lucide-react'
import { useState } from 'react'

import { ConfirmDialog } from '../../../components/ConfirmDialog'
import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { toast } from '../../../components/ui/toast'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { useTeamMembers } from '../../../lib/bindingAccess'
import { queryClient } from '../../../lib/query/client'
import { DiffLine } from '../../../views/github-repo/ChangedFile'

import { isDeliverableConflict, isDeliverableForbidden } from './client'
import { DeliverableSummaryAction } from './DeliverySummary'
import { listVersions, readVersion, restoreVersion } from './history'
import { authorName, commentDateLabel } from './labels'
import { lineDiff } from './lineDiff'
import { deliverableKeys, refreshDeliverables, useDeliverableHistoryEnabled } from './queries'

import type { Deliverable } from './contract'
import type { DeliverableVersion } from './history'

/** The actions beside a deliverable's header: the delivery summary and, where the server keeps
 *  them, its versions. */
export function DeliverableActions({
  teamId,
  item,
  onOpenConversation,
}: {
  teamId: string
  item: Deliverable
  onOpenConversation: (sessionId: string) => void
}) {
  const enabled = useDeliverableHistoryEnabled(teamId)
  const [open, setOpen] = useState(false)

  return (
    <>
      <DeliverableSummaryAction teamId={teamId} item={item} size="sm" />
      {enabled && (
        <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
          <History className="size-3.5" aria-hidden />
          {t('Version history')}
        </Button>
      )}
      {open && (
        <VersionHistory
          teamId={teamId}
          item={item}
          onClose={() => setOpen(false)}
          onOpenConversation={onOpenConversation}
        />
      )}
    </>
  )
}

function VersionHistory({
  teamId,
  item,
  onClose,
  onOpenConversation,
}: {
  teamId: string
  item: Deliverable
  onClose: () => void
  onOpenConversation: (sessionId: string) => void
}) {
  const userId = useCurrentUser()?.id ?? ''
  const members = useTeamMembers(teamId)
  const [picked, setPicked] = useState<number | null>(null)
  const [confirming, setConfirming] = useState(false)
  const versions = useQuery(
    {
      queryKey: deliverableKeys.versions(teamId, userId, item.projectId, item.id),
      queryFn: () => listVersions(teamId, item.projectId, item.id),
    },
    queryClient,
  )
  const earlier = (versions.data ?? []).filter((row) => row.revision !== item.revision)
  const chosen = picked ?? earlier.at(0)?.revision ?? null
  const version = useQuery(
    {
      queryKey: [...deliverableKeys.versions(teamId, userId, item.projectId, item.id), chosen],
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
        await queryClient.invalidateQueries({
          queryKey: deliverableKeys.versions(teamId, userId, item.projectId, item.id),
        })
        void refreshDeliverables(teamId, userId, item.projectId)
        toast.success(t('Version {n} restored', { n: revision }))
        onClose()
      },
      onError: (error: unknown) => {
        if (isDeliverableConflict(error))
          toast.error(t('This deliverable changed elsewhere. Close and open it again.'))
        else if (isDeliverableForbidden(error))
          toast.error(t('You cannot change this deliverable.'))
        else toast.apiError(t('Could not restore this version'), error)
      },
    },
    queryClient,
  )
  const who = (row: DeliverableVersion) => authorName(row.author, userId, members)
  const shown = version.data

  return (
    <Modal
      open
      onClose={restore.isPending ? undefined : onClose}
      title={t('Version history')}
      width={900}
    >
      <div className="flex min-h-[360px] gap-4 p-4 text-sm text-main">
        <ol className="w-[240px] shrink-0 space-y-1" aria-label={t('Version history')}>
          {(versions.data ?? []).map((row) => (
            <li key={row.revision}>
              <button
                type="button"
                aria-current={row.revision === chosen ? 'true' : undefined}
                disabled={row.revision === item.revision}
                onClick={() => setPicked(row.revision)}
                className={clsx(
                  'w-full rounded-lg px-2.5 py-2 text-left outline-none transition-colors hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus disabled:cursor-default disabled:hover:bg-transparent',
                  row.revision === chosen && 'bg-state-selected',
                )}
              >
                <span className="block text-[12.5px] font-medium">
                  {row.revision === item.revision
                    ? t('Current version · v{n}', { n: row.revision })
                    : `v${String(row.revision)}`}
                </span>
                <span className="block text-[11.5px] text-tertiary">
                  {who(row)} · {commentDateLabel(row.createdAt)}
                </span>
              </button>
              {row.author.sessionId && (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => onOpenConversation(row.author.sessionId ?? '')}
                >
                  <MessageSquare className="size-3" aria-hidden />
                  {t('Open conversation')}
                </Button>
              )}
            </li>
          ))}
        </ol>
        <section className="min-w-0 flex-1 space-y-3">
          {versions.isLoading && <p role="status">{t('Loading…')}</p>}
          {versions.isError && <p className="text-error">{t('Could not load the history')}</p>}
          {versions.data && !earlier.length && (
            <p className="text-secondary">{t('No earlier versions')}</p>
          )}
          {version.isError && <p className="text-error">{t('Could not load this version')}</p>}
          {shown && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12.5px] text-secondary">
                  {t('What changed from version {n} to the current version', { n: shown.revision })}
                </p>
                {item.canManage && (
                  <Button
                    size="sm"
                    disabled={restore.isPending}
                    onClick={() => setConfirming(true)}
                  >
                    {t('Restore version')}
                  </Button>
                )}
              </div>
              {shown.title !== item.title && (
                <div className="overflow-hidden rounded-lg border border-line-control/80">
                  <DiffLine line={`- ${shown.title}`} />
                  <DiffLine line={`+ ${item.title}`} />
                </div>
              )}
              <div className="selectable max-h-[460px] overflow-auto rounded-lg border border-line-control/80 py-1">
                {lineDiff(shown.content ?? '', item.content).map((line, index) => (
                  <DiffLine key={index} line={line} />
                ))}
              </div>
            </>
          )}
        </section>
      </div>
      <ConfirmDialog
        open={confirming && Boolean(shown)}
        title={t('Restore version {n}?', { n: shown?.revision ?? '' })}
        description={t(
          'The title and text of that version come back as a new version. The current one stays in the history, and the status, folder and link do not change.',
        )}
        confirmLabel={t('Restore')}
        onClose={() => setConfirming(false)}
        onConfirm={() => {
          if (shown) restore.mutate(shown.revision)
        }}
      />
    </Modal>
  )
}
