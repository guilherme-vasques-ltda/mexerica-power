// Copyright Guilherme Vasques Ltda. See NOTICE.
import { ExternalLink, TriangleAlert } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'
import { openOnGithub } from '../../views/github-repo/openOnGithub'
import { checkOutcome, sortChecks } from '../../views/github-repo/pullRequestChecks'

import { reviewCompareUrls } from './snapshot'

import type { useReviewSnapshot } from './useReviewSnapshot'

type Review = ReturnType<typeof useReviewSnapshot>

const captureTime = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })

const CHECK_LABELS = {
  failure: t('Failed'),
  pending: t('In progress'),
  skipped: t('Skipped'),
  neutral: t('neutral'),
  success: t('Passed'),
}

export function ReviewSummaryNotice({
  review,
  repository,
  onReviewAgain,
}: {
  review: Review
  repository: string
  onReviewAgain?: () => void
}) {
  const { snapshot, freshness } = review

  if (!snapshot || !freshness || freshness.state === 'current') return null

  const comparison =
    freshness.state === 'outdated'
      ? reviewCompareUrls(repository, snapshot.revision, freshness.live)
      : []

  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px]">
      <p role="status" className="flex items-center gap-1.5 text-warning">
        <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
        {freshness.state === 'outdated'
          ? t('This review is out of date.')
          : t('Could not verify the version.')}
      </p>
      {comparison.map(({ part, url }) => (
        <Button key={part} size="xs" variant="ghost" onClick={() => openOnGithub(url)}>
          {part === 'head' ? t('Compare head commits') : t('Compare base commits')}
          <ExternalLink aria-hidden="true" className="size-3" />
        </Button>
      ))}
      {onReviewAgain && (
        <Button size="xs" variant="secondary" onClick={onReviewAgain}>
          {t('Review again')}
        </Button>
      )}
    </div>
  )
}

export function ReviewSummary({ review, paused }: { review: Review; paused: boolean }) {
  const { snapshot, freshness, capture, refresh } = review

  return (
    <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
      <section className="mx-auto max-w-6xl space-y-4 px-3 py-4 text-[13px] @sm:px-4 @xl:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-main">{t('Review summary')}</h2>
          <Button
            size="sm"
            variant="secondary"
            disabled={capture === 'checking' || paused}
            onClick={() => void refresh()}
          >
            {capture === 'checking'
              ? t('Checking…')
              : snapshot
                ? t('Review again')
                : t('Create review summary')}
          </Button>
        </div>
        {!snapshot && (capture === 'failed' || paused) && (
          <p role="status" className="text-warning">
            {t('Could not verify the version.')}
          </p>
        )}
        {snapshot && (
          <>
            {freshness?.state === 'current' && (
              <p role="status" className="text-secondary">
                {t('Current version')}
              </p>
            )}
            <dl className="flex flex-wrap gap-x-4 gap-y-1 text-secondary">
              <div className="flex items-baseline gap-1.5">
                <dt>{t('Date')}</dt>
                <dd>
                  <time dateTime={new Date(snapshot.capturedAt).toISOString()}>
                    {captureTime.format(snapshot.capturedAt)}
                  </time>
                </dd>
              </div>
              <div className="flex items-baseline gap-1.5">
                <dt>{t('Base commit')}</dt>
                <dd>
                  <code title={snapshot.revision.base} dir="ltr">
                    {snapshot.revision.base.slice(0, 12)}
                  </code>
                </dd>
              </div>
              <div className="flex items-baseline gap-1.5">
                <dt>{t('Head commit')}</dt>
                <dd>
                  <code title={snapshot.revision.head} dir="ltr">
                    {snapshot.revision.head.slice(0, 12)}
                  </code>
                </dd>
              </div>
            </dl>
            <div className="space-y-1">
              <h3 className="font-medium text-main">
                {t('Description by {name}', { name: snapshot.author })}
              </h3>
              <p className="break-words font-medium text-secondary">{snapshot.title}</p>
              <p
                className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-secondary"
                tabIndex={0}
              >
                {snapshot.description ?? t('No description provided.')}
              </p>
            </div>
            <div className="space-y-1">
              <h3 className="font-medium text-main">
                {t('Files changed ({count})', { count: snapshot.changedFiles })}
              </h3>
              {snapshot.files.length < snapshot.changedFiles && (
                <p className="text-tertiary">{t('Partial file list')}</p>
              )}
              {snapshot.files.length > 0 && (
                <ul className="list-disc space-y-0.5 ps-5 font-mono text-secondary">
                  {snapshot.files.map((file) => (
                    <li key={file} className="break-all" dir="auto">
                      {file}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="space-y-1">
              <h3 className="font-medium text-main">{t('Checks reported for the head commit')}</h3>
              {snapshot.checks.length > 0 ? (
                <details className="text-secondary" open={snapshot.checks.length <= 4}>
                  <summary className="cursor-pointer">{t('View details')}</summary>
                  <ul className="mt-1 space-y-1 ps-4">
                    {sortChecks(snapshot.checks).map((check) => (
                      <li key={check.id} className="flex flex-wrap items-baseline gap-x-2">
                        <bdi className="min-w-0 break-words font-medium">{check.name}</bdi>
                        <span className="text-tertiary">{CHECK_LABELS[checkOutcome(check)]}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : (
                <p className="text-secondary">{t('No check results available.')}</p>
              )}
            </div>
            <p className="text-secondary">{t('Manual testing has not been verified.')}</p>
          </>
        )}
      </section>
    </div>
  )
}
