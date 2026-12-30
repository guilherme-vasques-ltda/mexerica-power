import { Button } from '../../../components/ui/button'
import { locale, t } from '../../../i18n'
import { RESEARCH_SERVICE_INFO } from '../../research/contract'

import type { WatchProposal, WatchView } from './contract'

export function WatchDetails({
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
