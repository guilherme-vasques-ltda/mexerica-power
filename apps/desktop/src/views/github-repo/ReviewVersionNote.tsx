// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n'

import { openOnGithub } from './openOnGithub'
import { reviewComparisonUrl } from './pullRequestReviews'

import type { GithubPRReview, GithubPullRef } from '../../types'

export function ReviewVersionNote({
  review,
  pullRef,
  version,
}: {
  review: GithubPRReview
  pullRef: GithubPullRef
  version: 'outdated' | 'unverified'
}) {
  const comparison = version === 'outdated' ? reviewComparisonUrl(review, pullRef) : null

  return (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 px-4 py-2 text-[12px] text-secondary">
      <span>
        {version === 'outdated'
          ? t('Review on an earlier version')
          : t('Review version unverified')}
      </span>
      {comparison && (
        <button
          type="button"
          className="shrink-0 rounded text-link hover:underline"
          onClick={() => openOnGithub(comparison)}
        >
          {t('Compare changes')}
        </button>
      )}
    </div>
  )
}
