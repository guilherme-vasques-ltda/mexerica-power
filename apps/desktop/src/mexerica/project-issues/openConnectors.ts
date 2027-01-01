import { openInApp } from '../../app/workspace/openInApp'
import { emptyNavigation } from '../../lib/app-routes/parseShared'
import { pageLocationForNavigation } from '../../lib/appRoutes'

/** Where a person connects their Linear account, as other screens open it. */
export const openConnectors = (teamId: string) =>
  openInApp(
    pageLocationForNavigation(emptyNavigation({ kind: 'team', teamId }, 'team.integrations')).href,
  )
