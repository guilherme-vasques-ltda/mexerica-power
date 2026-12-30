import { useMutation, useQuery } from '@tanstack/react-query'
import { ScanText } from 'lucide-react'
import { useState } from 'react'

import { ConfirmDialog } from '../../../components/ConfirmDialog'
import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { AppSelect } from '../../../components/ui/select'
import { toast } from '../../../components/ui/toast'
import { locale, t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { RESEARCH_SERVICE_INFO } from '../../research/contract'
import { openDriveDocument } from '../open'

import { updateWatch, useSourceWatchAvailability, watchDetail, watchList } from './client'
import { WatchForm } from './WatchForm'

import type { DriveChoice } from '../contract'
import type { SourceWatchOperation, WatchProposal, WatchView } from './contract'

type Props = {
  teamId: string
  userId: string
  currentId: string
  agents: DriveChoice[]
  onRevision: () => void
  onLocate?: (proposal: WatchProposal) => boolean
}

export function SourceWatchAction(props: Props) {
  const enabled = useSourceWatchAvailability(props.teamId, props.userId)
  const [open, setOpen] = useState(false)

  if (!enabled) return null

  return (
    <>
      <Button size="xs" variant="ghost" onClick={() => setOpen(true)}>
        <ScanText aria-hidden className="size-4 text-link" />
        {t('Follow sources')}
      </Button>
      {open && <Watches {...props} close={() => setOpen(false)} />}
    </>
  )
}

function Watches({
  teamId,
  userId,
  currentId,
  agents,
  onRevision,
  onLocate,
  close,
}: Props & { close: () => void }) {
  const list = useQuery(watchList(teamId, userId), queryClient)
  const [id, select] = useState('')
  const [form, setup] = useState(false)
  const [approve, setApprove] = useState<{
    proposal: WatchProposal
    id: string
    revision: string
  }>()
  const selectedId = id || (!form && list.data?.[0]?.id) || ''
  const details = useQuery(watchDetail(teamId, userId, selectedId), queryClient)
  const review = details.isFetching || details.isError ? undefined : details.data
  const perform = useMutation(
    {
      mutationFn: (op: Exclude<SourceWatchOperation, { kind: 'sourceWatches' | 'sourceWatch' }>) =>
        updateWatch(teamId, op),
      onSuccess: async (answer, op) => {
        if ('status' in answer) {
          queryClient.setQueryData(watchDetail(teamId, userId, answer.id).queryKey, answer)
          select(answer.id)
          setup(false)
        }
        if (op.kind === 'stopSourceWatch') {
          queryClient.setQueryData(watchList(teamId, userId).queryKey, (prior) =>
            prior?.filter((watch) => watch.id !== op.id),
          )
          select('')
          setup(false)
        }
        if (op.kind === 'approveSourceWatch') {
          setApprove(undefined)
          if (op.approval.documentId === currentId) onRevision()
          await details.refetch()
          toast.success(t('Saved'))
        }
        await queryClient.invalidateQueries({
          queryKey: watchList(teamId, userId).queryKey,
          exact: true,
        })
      },
      onError: (error) => {
        setApprove(undefined)
        toast.apiError(t('Could not update source watch'), error, { fallback: t('Try again.') })
        if (selectedId) void details.refetch()
      },
    },
    queryClient,
  )
  const busy = perform.isPending

  return (
    <Modal open onClose={close} title={t('Follow sources')} width={620} closeOnBackdrop={false}>
      <div className="space-y-4 text-sm">
        {list.isPending && <p role="status">{t('Loading…')}</p>}
        {list.isError && (
          <Button variant="secondary" onClick={() => void list.refetch()}>
            {t('Try again')}
          </Button>
        )}
        {!form && (
          <div className="flex flex-wrap items-center gap-2">
            {list.data?.length ? (
              <AppSelect
                ariaLabel={t('Source')}
                value={selectedId}
                onValueChange={select}
                options={list.data.map((watch) => ({
                  value: watch.id,
                  label: watch.label ?? watch.url,
                }))}
                disabled={busy}
              />
            ) : !list.isError && !list.isPending ? (
              <p>{t('No sources followed yet')}</p>
            ) : null}
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                select('')
                setup(true)
              }}
            >
              {t('Follow a value')}
            </Button>
          </div>
        )}
        {form && (
          <WatchForm
            teamId={teamId}
            userId={userId}
            currentId={currentId}
            agents={agents}
            busy={busy}
            submit={(input) => perform.mutate({ kind: 'createSourceWatch', input })}
          />
        )}
        {selectedId && (details.isPending || details.isFetching) && (
          <p role="status">{t('Loading…')}</p>
        )}
        {selectedId && details.isError && (
          <Button variant="secondary" onClick={() => void details.refetch()}>
            {t('Try again')}
          </Button>
        )}
        {review && (
          <WatchDetails
            review={review}
            busy={busy}
            check={() =>
              perform.mutate({ kind: 'checkSourceWatch', id: review.id, revision: review.revision })
            }
            stop={() => perform.mutate({ kind: 'stopSourceWatch', id: review.id })}
            approve={(proposal) =>
              setApprove({ proposal, id: review.id, revision: review.revision })
            }
            open={(proposal) => {
              close()
              if (proposal.documentId !== currentId || !onLocate?.(proposal))
                openDriveDocument(teamId, proposal.documentId)
            }}
          />
        )}
      </div>
      {approve && review?.status === 'ready' && (
        <ConfirmDialog
          open
          title={t('Create revision')}
          description={
            <>
              <p>{approve.proposal.replacement}</p>
              <p>{t('The previous version stays in Drive history.')}</p>
            </>
          }
          confirmLabel={t('Create revision')}
          onClose={() => setApprove(undefined)}
          onConfirm={() =>
            perform
              .mutateAsync({
                kind: 'approveSourceWatch',
                id: approve.id,
                approval: {
                  revision: approve.revision,
                  documentId: approve.proposal.documentId,
                  sequence: approve.proposal.sequence,
                  version: approve.proposal.version,
                },
              })
              .then(() => undefined)
              .catch(() => undefined)
          }
        />
      )}
    </Modal>
  )
}

function WatchDetails({
  review,
  busy,
  check,
  stop,
  approve,
  open,
}: {
  review: WatchView
  busy: boolean
  check: () => void
  stop: () => void
  approve: (proposal: WatchProposal) => void
  open: (proposal: WatchProposal) => void
}) {
  const blocked = review.status === 'blocked'
  const checking = review.status === 'checking'
  const receipt = review.last
  const service = RESEARCH_SERVICE_INFO[review.service]?.name

  return (
    <div className="space-y-4">
      <div className="min-w-0 break-all text-secondary">
        {review.url}
        {service && <> · {service}</>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={busy || blocked || checking} onClick={check}>
          {t('Check source')}
        </Button>
        {checking && (
          <Button variant="secondary" disabled={busy} onClick={check}>
            {t('Check status')}
          </Button>
        )}
        <Button variant="ghost" disabled={busy} onClick={stop}>
          {t('Stop following')}
        </Button>
      </div>
      {service && (
        <p className="text-secondary">
          {t('{service} receives the URL only. Your account may be charged.', { service })}
        </p>
      )}
      {checking && <p role="status">{t('Reading source…')}</p>}
      {blocked && <p role="status">{t('The source or a document is unavailable.')}</p>}
      {review.status === 'unavailable' && <p role="status">{t('No evidence')}</p>}
      {receipt && (
        <p className="text-xs text-tertiary">
          <time dateTime={receipt.checkedAt}>
            {new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }).format(
              new Date(receipt.checkedAt),
            )}
          </time>
          {' · '}
          {receipt.usageUnknown
            ? t('Usage unknown')
            : t('Reads counted: {n}', { n: receipt.calls })}
        </p>
      )}
      {review.status === 'ready' && review.evidence && (
        <blockquote className="break-words border-s border-line-control ps-3 text-secondary">
          {review.evidence.excerpt}
        </blockquote>
      )}
      {review.status === 'ready' && !review.proposals.length && (
        <p>{t('No passages need revision')}</p>
      )}
      {review.proposals.map((proposal) => (
        <section key={proposal.documentId} className="space-y-2 rounded-lg bg-surface-sunken p-3">
          <h3 className="break-words font-medium">{proposal.title}</h3>
          <dl className="space-y-1 break-words">
            <dt className="text-xs text-tertiary">{t('Original statement')}</dt>
            <dd>{proposal.original}</dd>
            <dt className="text-xs text-tertiary">{t('Proposed correction')}</dt>
            <dd>{proposal.replacement}</dd>
          </dl>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="xs" variant="secondary" onClick={() => approve(proposal)} disabled={busy}>
              {t('Create revision')}
            </Button>
            <Button size="xs" variant="ghost" onClick={() => open(proposal)} disabled={busy}>
              {t('Open')}
            </Button>
          </div>
        </section>
      ))}
    </div>
  )
}
