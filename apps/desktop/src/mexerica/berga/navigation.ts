import { openInApp } from '../../app/workspace/openInApp.ts'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes.ts'

import { BERGA_TOWER_PAGE } from './page.ts'

/** Opens the Control tower in the main area. */
export function openControlTower(teamId: string) {
  openInApp(
    pageLocationForNavigation(emptyNavigation({ kind: 'team', teamId }, BERGA_TOWER_PAGE)).href,
  )
}
