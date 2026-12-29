// The review watch on a linked GitHub PR (MEP-1384): how its state reads and who may switch it.
import { t } from '../../i18n/index.ts'

import type { PrWatch, SessionResource } from '../../api/session-resource-types'

/** The automatic fix attempts the server allows before the watch pauses. */
export const MAX_AUTO_FIXES = 3

/** An open GitHub pull request whose server reports a watch; everything else shows none. */
export function watchedPull(resource: SessionResource): PrWatch | null {
  if (resource.provider !== 'github' || resource.kind === 'issue') return null
  if (resource.state !== 'open') return null

  return resource.watch ?? null
}

export function needsPullReview(resource: SessionResource): boolean {
  const review = resource.pullReview

  if (resource.health) return true

  return Boolean(review && (review.checksSettled !== true || review.blockers.length > 0))
}

/** The watch's state as a person reads it, e.g. "Fixing a failure (1/3)". */
export function prWatchText(watch: PrWatch): string {
  if (!watch.enabled) return t('Review watch off')
  if (watch.status === 'paused') return t('Review watch paused · needs you')
  if (watch.status === 'green') return t('All green · ready to approve')
  if (watch.status === 'fixing')
    return t('Fixing a failure ({n}/{max})', { n: watch.attempts, max: MAX_AUTO_FIXES })

  return t('Watching the review…')
}

/** What the switch turns on: a paused watch resumes with its attempts back to zero. */
export function prWatchOn(watch: PrWatch): boolean {
  return watch.enabled && watch.status !== 'paused'
}
