import { createElement } from 'react'

import { t } from '../../i18n'

import { BergaDetails } from './BergaDetails'

import type { UserInfo } from '../../types'

export { BergaFace } from './Welcome'

/** What BERGA's chat passes its summary panel: its details first, and still a Task's sections. */
export function bergaSummary(teamId: string, sessionId: string, user: UserInfo) {
  return {
    label: t('Bot details'),
    keepTaskSections: true,
    lead: createElement(BergaDetails, { teamId, sessionId, user }),
  }
}
