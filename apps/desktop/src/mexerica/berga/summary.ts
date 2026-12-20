import { createElement } from 'react'

import { t } from '../../i18n'

import { BergaDetails } from './BergaDetails'
import { BERGA_NAME } from './name'

import type { UserInfo } from '../../types'

export { BergaFace } from './Welcome'

/** What BERGA's chat passes its summary panel: its details first, and still a Task's sections. */
export function bergaSummary(
  teamId: string,
  sessionId: string,
  user: UserInfo,
  onOpenSession?: (sessionId: string) => void,
) {
  return {
    label: t('Bot details'),
    keepTaskSections: true,
    lead: createElement(BergaDetails, { teamId, sessionId, user, onOpenSession }),
  }
}

/** Berga's chat shows Berga's name, whatever an older server stored as its title. */
export function bergaTitle(berga: boolean | undefined, title: string): string {
  return berga ? BERGA_NAME : title
}
