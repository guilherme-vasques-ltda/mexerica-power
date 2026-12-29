import { t } from '../../i18n/index.ts'

import type { SessionResource } from '../../api/session-resource-types'

/** The preview names every reason while the tag shows just its primary mark. */
export function resourceBlockerLabels(resource: SessionResource): string[] {
  if (resource.provider !== 'github' || resource.state !== 'open') return []
  const blockers = resource.pullReview?.blockers ?? []

  if (blockers.length < 2) return []
  const labels = {
    checks_failed: t('Checks failed'),
    changes_requested: t('Changes requested'),
    conflict: t('Merge conflict'),
  }

  return blockers.map((reason) => labels[reason])
}
