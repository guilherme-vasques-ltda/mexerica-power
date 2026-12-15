// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { locale, t } from '../i18n/index.ts'
import { WEB_BASE_URL } from '../lib/webBaseUrl.ts'

import type { Design, ScreenReview } from './schema.ts'

export function implementationRequest(design: Design, review: ScreenReview, criteria: string) {
  const base = `${WEB_BASE_URL}/teams/${design.teamId}`
  const approved = review.approved

  if (!approved) throw new Error('Missing approval')
  const lines = [
    t(
      'Implement only the approved screen. Check the version and the linked step first. Stop if either changed. Do not publish.',
    ),
    `${t('Approved version')} · ${new Date(approved.version).toLocaleString(locale)}`,
    `${base}/designs/${design.id}?approval=${approved.id}`,
  ]

  if (review.step) {
    const { viewId: view, nodeId: step, mapId } = review.step

    lines.push(
      t('Step'),
      `${base}/architecture/${mapId}?${new URLSearchParams({ view, step }).toString()}`,
    )
  }
  lines.push(criteria.trim())

  return lines.join('\n')
}
