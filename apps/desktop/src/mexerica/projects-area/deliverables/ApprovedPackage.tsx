import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { Checkbox } from '../../../components/ui/checkbox'
import { toast } from '../../../components/ui/toast'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { useCapability } from '../../projects/queries'

import { approvedZip } from './approvedZip'
import { saveDeliverablesZip } from './client'
import { ZIP_LIMITS } from './exportZip'
import { listApprovals } from './history'
import { deliverableKeys } from './queries'
import { ApprovalLabel } from './VersionApproval'

import type { DeliverableSummary } from './contract'

type Props = { teamId: string; projectId: string; items: DeliverableSummary[]; zipName: string }

export function ApprovedPackage(props: Props) {
  const enabled = useCapability(props.teamId, 'deliverableApprovals')
  const [open, setOpen] = useState(false)

  if (!enabled) return null

  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        {t('Download approved versions')}
      </Button>
      {open && <PackagePreview {...props} close={() => setOpen(false)} />}
    </>
  )
}

function PackagePreview({
  teamId,
  projectId,
  items,
  zipName,
  close,
}: Props & { close: () => void }) {
  const userId = useCurrentUser()?.id ?? ''
  const [picked, select] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const active = useRef(true)

  useEffect(() => {
    active.current = true

    return () => {
      active.current = false
    }
  }, [])
  const query = useQuery(
    {
      queryKey: [...deliverableKeys.all(teamId, userId), 'approvals', projectId],
      queryFn: () => listApprovals(teamId, projectId),
      refetchOnMount: 'always',
      gcTime: 0,
    },
    queryClient,
  )
  const visible = new Set(items.map((item) => item.id))
  const approved = (query.data ?? []).filter((row) => visible.has(row.deliverableId))
  const selection = approved.filter((row) => picked.includes(row.approval.id))
  const excluded = items.filter((item) => !approved.some((row) => row.deliverableId === item.id))
  const stale = selection.length !== picked.length
  const changed = t('This deliverable changed elsewhere. Close and open it again.')
  const save = async () => {
    setBusy(true)
    try {
      const built = await approvedZip(teamId, projectId, selection, () => active.current)

      if (!active.current) return
      if (!built) {
        toast.error(changed)
        void query.refetch()

        return
      }
      if (!built.ok) {
        toast.error(
          t('Could not make the ZIP'),
          built.reason === 'too_large'
            ? t('The selection adds up to {size} and the ZIP takes up to 50 MB. Select fewer.', {
                size: `${String(Math.ceil(built.bytes / 1024 / 1024))} MB`,
              })
            : t('Could not make the ZIP'),
        )

        return
      }
      const result = await saveDeliverablesZip(zipName, built.bytes)

      if (result.saved && active.current) {
        toast.success(t('ZIP saved'), t('{n} file(s)', { n: String(selection.length) }))
        close()
      }
    } catch (error) {
      if (active.current) toast.apiError(changed, error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open onClose={close} title={t('Download approved versions')} width={600}>
      <div className="space-y-3 p-5 text-sm">
        <p>{t('External links may change and are left out.')}</p>
        {query.isLoading ? (
          <p role="status">{t('Loading…')}</p>
        ) : query.isError || stale ? (
          <p role="alert">{changed}</p>
        ) : (
          <div className="max-h-[50vh] space-y-3 overflow-auto">
            {approved.map((row) => {
              const id = row.approval.id
              const title = `${row.folder ? row.folder + ' / ' : ''}${row.title} · v${String(row.revision)}`
              const index = selection.indexOf(row)

              return (
                <div key={id} className="flex items-center gap-2">
                  <Checkbox
                    disabled={busy}
                    aria-label={t('Select {name}', { name: title })}
                    checked={index >= 0}
                    onCheckedChange={(on) =>
                      select((current) => (on ? [...current, id] : current.filter((v) => v !== id)))
                    }
                  />
                  <div className="min-w-0 wrap-anywhere">
                    {index >= 0 ? `${String(index + 1)} · ` : ''}
                    {title}
                    <div className="text-xs text-secondary">
                      <ApprovalLabel teamId={teamId} approval={row.approval} />
                    </div>
                  </div>
                </div>
              )
            })}
            {!approved.length && <p>{t('No results')}</p>}
            {excluded.length > 0 && (
              <div className="text-secondary">
                <h3>{t('Not in the package')}</h3>
                {excluded.map((row) => (
                  <p className="wrap-anywhere" key={row.id}>
                    {row.folder ? row.folder + ' / ' : ''}
                    {row.title}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}
        {selection.length > ZIP_LIMITS.maxItems && (
          <p role="alert">
            {t('You selected {count} deliverables and the ZIP takes up to 200. Select fewer.', {
              count: String(selection.length),
            })}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={close}>
            {t('Cancel')}
          </Button>
          <Button
            disabled={
              busy ||
              !selection.length ||
              stale ||
              query.isError ||
              query.isFetching ||
              selection.length > ZIP_LIMITS.maxItems
            }
            onClick={() => void save()}
          >
            {busy ? t('Loading…') : t('Download')} · {selection.length}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
