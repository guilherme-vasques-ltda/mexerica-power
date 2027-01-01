import { useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { AppSelect } from '../../../components/ui/select'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { useTeamMembers } from '../../../lib/bindingAccess'
import { queryClient } from '../../../lib/query/client'
import { LoadFailed } from '../../../views/settings/shared'

import { CommentComposer } from './CommentComposer'
import { CorrectionCard } from './CorrectionCard'
import { isWebLink } from './contract'
import { CORRECTION_TEXT } from './correctionContract'
import { isAccessLost, useCorrections } from './corrections'
import { DeliverableBody, DeliverableMissing, DeliverableSkeleton } from './DeliverableParts'
import { DeliverableSubpage } from './DeliverableSubpage'
import { listVersions, readVersion } from './history'
import { authorName, commentDateLabel } from './labels'
import { openDeliverablesPage } from './navigation'
import { deliverableKeys, deliverableQuery } from './queries'

import type { Deliverable } from './contract'
import type { Correction } from './corrections'

/** What a deliverable still needs, beside the version being checked (MEP-2646). */
export function CorrectionsPage({
  teamId,
  projectId,
  deliverableId,
}: {
  teamId: string
  projectId: string
  deliverableId: string
}) {
  const userId = useCurrentUser()?.id ?? ''
  const query = useQuery(
    {
      ...deliverableQuery(teamId, userId, projectId, deliverableId),
      enabled: Boolean(userId),
      refetchInterval: 60_000,
    },
    queryClient,
  )
  const corrections = useCorrections(teamId, projectId, deliverableId)
  const { enabled, loaded, list } = corrections
  const lost = isAccessLost(query.error) || isAccessLost(list.error)
  const item = lost ? undefined : query.data
  const page = { teamId, projectId, label: t('Corrections'), wide: true }
  const failed = (query.isError || list.isError) && (
    <LoadFailed
      message={t('Could not load the corrections.')}
      onRetry={() => {
        void query.refetch()
        void list.refetch()
      }}
    />
  )

  if (enabled && item && loaded)
    return (
      <DeliverableSubpage {...page} item={item}>
        {failed}
        <Corrections teamId={teamId} item={item} corrections={corrections} />
      </DeliverableSubpage>
    )

  return (
    <DeliverableSubpage {...page}>
      {lost ? (
        <DeliverableMissing onBack={() => openDeliverablesPage(teamId, projectId)} />
      ) : enabled ? (
        failed || <DeliverableSkeleton />
      ) : (
        <p className="text-[13px] text-secondary">{t('Not available')}</p>
      )}
    </DeliverableSubpage>
  )
}

function Corrections({
  teamId,
  item,
  corrections,
}: {
  teamId: string
  item: Deliverable
  corrections: ReturnType<typeof useCorrections>
}) {
  const userId = useCurrentUser()?.id ?? ''
  const members = useTeamMembers(teamId)
  // Kept on the version being read: a save that arrives meanwhile does not move it.
  const [picked, setPicked] = useState(item.revision)
  const version = useVersion(teamId, item, picked)
  // The same text sent again after a lost answer keeps its id, so the server keeps one report.
  const draft = useRef({ id: '', text: '' })
  const { items, canReport, canConfirm, busy, report, suggest, confirm, reopen } = corrections
  const open = items.filter((row) => row.status === 'open')
  const confirmed = items.filter((row) => row.status === 'confirmed')
  const card = (row: Correction) => (
    <CorrectionCard
      key={row.id}
      row={row}
      shown={version.shown ? picked : null}
      canReport={canReport}
      canConfirm={canConfirm}
      busy={busy}
      nameOf={(source) => authorName(source, userId, members)}
      onSee={setPicked}
      onSuggest={(revision) => suggest.mutate({ row, revision })}
      onConfirm={(revision) => confirm.mutate({ row, revision })}
      onReopen={() => reopen.mutate(row)}
    />
  )

  return (
    <div className="@container space-y-4">
      <p className="text-[13px] text-secondary">
        {t('Each problem stays open until a person checks a version and confirms it.')}
      </p>
      <div className="flex flex-col gap-6 @[52rem]:flex-row @[52rem]:items-start">
        <div className="w-full space-y-5 @[52rem]:w-[360px] @[52rem]:shrink-0">
          {canReport && (
            <CommentComposer
              label={t('Describe a problem')}
              action={t('Add correction')}
              busy={busy}
              maxLength={CORRECTION_TEXT}
              onSubmit={(text) => {
                if (draft.current.text !== text) draft.current = { id: crypto.randomUUID(), text }

                return report.mutateAsync(draft.current).then(() => {
                  draft.current = { id: '', text: '' }
                })
              }}
            />
          )}
          <section className="space-y-2" aria-label={t('To fix')}>
            <h2 className="text-[14px] font-semibold text-main">
              {t('To fix')} <Count value={open.length} />
            </h2>
            {open.length ? (
              <ul className="space-y-2">{open.map(card)}</ul>
            ) : (
              <p className="text-[12.5px] text-secondary">{t('Nothing to fix.')}</p>
            )}
          </section>
          {confirmed.length > 0 && (
            <section className="space-y-2" aria-label={t('Fixes confirmed')}>
              <h2 className="text-[14px] font-semibold text-main">
                {t('Fixes confirmed')} <Count value={confirmed.length} />
              </h2>
              <ul className="space-y-2">{confirmed.map(card)}</ul>
            </section>
          )}
        </div>
        <section className="min-w-0 flex-1 space-y-3" aria-label={t('Version to check')}>
          <AppSelect
            size="sm"
            className="w-full max-w-[320px]"
            value={String(picked)}
            ariaLabel={t('Version to check')}
            options={version.options}
            onValueChange={(value) => setPicked(Number(value))}
          />
          {version.failed && (
            <p role="alert" className="text-[13px] text-secondary">
              {t('Could not load this version')}
            </p>
          )}
          {version.loading && (
            <p role="status" className="text-[13px] text-secondary">
              {t('Loading…')}
            </p>
          )}
          {version.shown && (
            <>
              <h2 className="text-[14px] font-semibold text-main wrap-anywhere">
                {version.shown.title}
              </h2>
              {version.shown.link && <VersionLink link={version.shown.link} />}
              <DeliverableBody
                teamId={teamId}
                item={{ ...item, ...version.shown, link: version.shown.link ?? null }}
              />
            </>
          )}
        </section>
      </div>
    </div>
  )
}

/** The whole address, so it is read before it is confirmed. */
const VersionLink = ({ link }: { link: string }) =>
  isWebLink(link) ? (
    <button
      type="button"
      className="block text-start text-[13px] text-action-primary underline-offset-2 wrap-anywhere hover:underline"
      onClick={() => void window.api.appOpenExternal(link)}
    >
      {link}
    </button>
  ) : (
    <p className="text-[13px] text-secondary wrap-anywhere">{link}</p>
  )

const Count = ({ value }: { value: number }) => (
  <span className="font-normal tabular-nums text-tertiary">{value}</span>
)

/** The text of one version: the deliverable itself when it is the current one, which is all there
 *  is for one saved before the history existed. */
function useVersion(teamId: string, item: Deliverable, revision: number) {
  const userId = useCurrentUser()?.id ?? ''
  const key = deliverableKeys.versions(teamId, userId, item.projectId, item.id)
  const current = revision === item.revision
  const versions = useQuery(
    {
      queryKey: key,
      queryFn: () => listVersions(teamId, item.projectId, item.id),
      refetchInterval: 60_000,
    },
    queryClient,
  )
  const one = useQuery(
    {
      queryKey: [...key, revision],
      queryFn: () => readVersion(teamId, item.projectId, item.id, revision),
      enabled: !current,
    },
    queryClient,
  )
  const rows = (versions.data ?? []).filter((row) => row.revision !== item.revision)
  const options = [
    { value: String(item.revision), label: t('Current version · v{n}', { n: item.revision }) },
    ...rows.map((row) => ({
      value: String(row.revision),
      label: `v${String(row.revision)} · ${commentDateLabel(row.createdAt)}`,
    })),
  ]

  if (!options.some((option) => option.value === String(revision)))
    options.push({ value: String(revision), label: `v${String(revision)}` })

  return {
    options,
    shown: current ? item : one.isError ? undefined : one.data,
    loading: !current && one.isLoading,
    failed: !current && one.isError,
  }
}
