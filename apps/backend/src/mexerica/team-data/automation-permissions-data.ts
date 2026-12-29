// What automations may do alone (MEP-1790), for the registry.
import { leftOutRuns } from '../automation-permissions/left-out'
import { automationPermissions } from '../automation-permissions/store'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

export const AUTOMATION_PERMISSIONS_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_automation_permissions',
  holds:
    'Native actions and personal read grants, minimal read history and encrypted private results',
  exported: false,
  why: 'Local automations and encrypted results stay on this server. Only the owner can grant access again.',
  eraseTeam: (teamId) => automationPermissions().deleteMany({ teamId: sameTeam(teamId) }),
  eraseAccount: (userId) => automationPermissions().deleteMany({ userId }),
}

export const AUTOMATION_LEFT_OUT_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_automation_left_out',
  holds: 'The steps each automation left out in the last 30 days: a folder, a site or nothing else',
  exported: false,
  why: 'It belongs to a Trigger of this server, which is not migrated, and expires by itself',
  eraseTeam: (teamId) => leftOutRuns().deleteMany({ teamId: sameTeam(teamId) }),
  eraseAccount: (userId) => leftOutRuns().deleteMany({ userId }),
}
