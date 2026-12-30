// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Mexerica's own team pages: Plugins, the Projects area (`/projects/<project>/<group>`) and Berga.
import { BERGA_TOWER_PAGE } from '../../mexerica/berga/page.ts'
import { DEVICE_APPS_PAGE } from '../../mexerica/device-apps/page.ts'
import { MAIL_PAGE } from '../../mexerica/mail/page.ts'
import { MARKETPLACE_PAGE } from '../../mexerica/marketplace/page.ts'
import { PERSONAL_NOTES_PAGE } from '../../mexerica/personal-notes/contract.ts'
import { PERSONAL_PEOPLE_PAGE } from '../../mexerica/personal-people/contract.ts'
import { CAPY_CAPTAIN_PAGE } from '../../mexerica/bot-bridge/capy-page.ts'
import { RESOURCE_MONITOR_PAGE } from '../../mexerica/resource-monitor/contract.ts'
import { SHARED_TASKS_PAGE } from '../../mexerica/shared-tasks/contract.ts'
import { PERSONAL_TASKS_PAGE } from '../../mexerica/personal-tasks/contract.ts'

import { emptyNavigation } from './parseShared.ts'

import type { Scope } from '../../types'
import type { NavigationSnapshot } from './types.ts'

/** The first path segments of a team page that Mexerica parses below. */
export const MEXERICA_PAGES = new Set([
  'plugins',
  'projects',
  'berga',
  'shared-tasks',
  'personal-tasks',
  'people',
  'notes',
  'bot-resource-use',
  'capy-captain',
  'mail',
  'marketplace',
  'device-apps',
])

export function mexericaNavigation(teamScope: Scope, rest: string[]): NavigationSnapshot | null {
  if (rest[0] === 'capy-captain')
    return rest.length === 1 ? emptyNavigation(teamScope, CAPY_CAPTAIN_PAGE) : null
  if (rest[0] === 'bot-resource-use')
    return rest.length === 1 ? emptyNavigation(teamScope, RESOURCE_MONITOR_PAGE) : null
  if (rest[0] === 'mail') return rest.length === 1 ? emptyNavigation(teamScope, MAIL_PAGE) : null
  if (rest[0] === 'device-apps') return emptyNavigation(teamScope, DEVICE_APPS_PAGE)
  if (rest[0] === 'marketplace') return emptyNavigation(teamScope, MARKETPLACE_PAGE)
  if (rest[0] === 'berga') return emptyNavigation(teamScope, BERGA_TOWER_PAGE)
  if (rest[0] === 'people')
    return rest.length === 1 ? emptyNavigation(teamScope, PERSONAL_PEOPLE_PAGE) : null
  if (rest[0] === 'notes')
    return rest.length === 1 ? emptyNavigation(teamScope, PERSONAL_NOTES_PAGE) : null
  if (rest[0] === 'shared-tasks') return emptyNavigation(teamScope, SHARED_TASKS_PAGE)
  if (rest[0] === 'personal-tasks')
    return rest.length === 1 ? emptyNavigation(teamScope, PERSONAL_TASKS_PAGE) : null
  if (rest[0] === 'projects') {
    if (rest[2] === 'workflows' && rest.length > 4) return null

    return emptyNavigation(
      teamScope,
      'team.projects',
      rest[1]
        ? {
            filter: (rest[2] === 'deliverables' || rest[2] === 'wiki' || rest[2] === 'workflows'
              ? rest.slice(1, 4)
              : rest.slice(1, 3)
            ).join('/'),
          }
        : {},
    )
  }

  return emptyNavigation(teamScope, 'team.plugins')
}
