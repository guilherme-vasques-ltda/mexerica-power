// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { applyFilter } from '../../views/cloud/shared'

import { ReadStatus } from './Controls'
import { useCenterRead, useCenterWrite } from './queries'

import type { CenterCommand, Proposal } from './contract'
import type { Owner } from './queries'

type Decision = Extract<CenterCommand, { op: 'decide' }>

function describe(kind: Proposal['kind']) {
  switch (kind) {
    case 'stale':
      return [t('Possibly outdated'), t('Move to Removed')]
    case 'duplicate':
      return [t('Possible duplicate'), t('Move to Removed')]
    case 'conflict':
      return [t('Conflicting memories'), t('Apply correction')]
    case 'correction':
      return [t('Repeated correction'), t('Apply correction')]
    case 'recurring':
      return [t('Repeated workflow'), t('Mark as method candidate')]
  }
}

export function Reviews({
  owner,
  filter,
  onCount,
}: {
  owner: Owner
  filter: string
  onCount?: (count: number) => void
}) {
  const settings = useCenterRead(owner, { op: 'settings' })
  const reviews = useCenterRead(owner, { op: 'reviews' })
  const decision = useCenterWrite<Decision>(owner)
  const items = applyFilter(reviews.isError ? [] : (reviews.data?.items ?? []), filter, (item) =>
    [...item.evidence, item.suggestedText, describe(item.kind)[0]].join(' '),
  )

  useEffect(() => onCount?.(items.length), [items.length, onCount])

  if (!reviews.data || reviews.isError) return <ReadStatus query={reviews} />
  const paused = settings.data?.paused === true
  const off = settings.data?.reviewEnabled === false && !settings.data.dreamingEnabled
  const outcomes = {
    archived: t('Moved to Removed. You can restore it later.'),
    corrected: t('Correction applied.'),
    candidate: t('Candidate saved. Publishing a Skill requires separate approval.'),
    dismissed: t('Suggestion dismissed.'),
  }

  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="font-semibold">{t('Personal suggestions')}</h3>
          <p className="text-secondary">
            {t(
              'Review the evidence before applying a change. Dismissed suggestions stay hidden for the same evidence.',
            )}
          </p>
          {(paused || off) && (
            <p className="text-tertiary">{t('New reviews are off. Manage them in Preferences.')}</p>
          )}
        </div>
        <Button
          variant="secondary"
          size="sm"
          disabled={reviews.isFetching || decision.isPending}
          onClick={() => void reviews.refetch()}
        >
          {t('Refresh')}
        </Button>
      </div>
      {decision.isSuccess && (
        <p role="status" className="text-status-success">
          {outcomes[decision.data.outcome]}
        </p>
      )}
      {!items.length && (
        <p className="text-tertiary">{filter ? t('No matches') : t('No suggestions to review.')}</p>
      )}
      {items.map((item) => {
        const [label, accept] = describe(item.kind)
        const decide = (action: Decision['action']) =>
          decision.mutate({ op: 'decide', id: item.id, revision: item.revision, action })
        const needsText = item.kind === 'conflict' || item.kind === 'correction'

        return (
          <article key={item.id} className="space-y-2 rounded-xl border border-line-control/60 p-4">
            <h4 className="font-semibold">{label}</h4>
            <ol className="space-y-1.5">
              {item.evidence.map((text, index) => (
                <li
                  key={index}
                  className="whitespace-pre-wrap break-words border-l-2 border-line-control pl-3 text-secondary"
                >
                  {text}
                </li>
              ))}
            </ol>
            {item.suggestedText && (
              <div className="rounded-lg bg-surface-sunken p-2.5">
                <div className="text-xs text-secondary">{t('Suggested text')}</div>
                <p className="whitespace-pre-wrap break-words">{item.suggestedText}</p>
              </div>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                size="sm"
                disabled={
                  decision.isPending || !item.evidence.length || (needsText && !item.suggestedText)
                }
                onClick={() => decide('accept')}
              >
                {accept}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={decision.isPending}
                onClick={() => decide('dismiss')}
              >
                {t('Dismiss')}
              </Button>
            </div>
          </article>
        )
      })}
    </>
  )
}
