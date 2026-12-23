// What automations may do alone (MEP-1790), for the registry.
import { automationPermissions } from '../automation-permissions/store'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

export const AUTOMATION_PERMISSIONS_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_automation_permissions',
  holds: 'The folders and sites the owner lets each automation use alone, and since when',
  exported: false,
  why: 'It belongs to a Trigger of this server, which is not migrated, and a permission is given again by its owner',
  eraseTeam: (teamId) => automationPermissions().deleteMany({ teamId: sameTeam(teamId) }),
  eraseAccount: (userId) => automationPermissions().deleteMany({ userId }),
}
