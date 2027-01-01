import { openInApp } from '../../app/workspace/openInApp.ts'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes.ts'

import { BERGA_TOWER_PAGE } from './page.ts'

let fullAsked = false

/** Whether the whole page was asked for, over the chat the old address opens. */
export const fullTowerAsked = () => fullAsked

export function fullTowerShown() {
  fullAsked = false
}

/** Opens the Control tower page itself, with its filters, notices, specialists and settings. */
export function openFullControlTower(teamId: string) {
  fullAsked = true
  openControlTower(teamId)
}

/** Opens the Control tower in the main area. */
export function openControlTower(teamId: string) {
  openInApp(
    pageLocationForNavigation(emptyNavigation({ kind: 'team', teamId }, BERGA_TOWER_PAGE)).href,
  )
}
