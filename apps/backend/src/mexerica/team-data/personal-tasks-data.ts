import { eraseAccountPersonalTasks, eraseTeamPersonalTasks } from '../personal-tasks/store'

import type { TeamDataEntry } from './registry'

export const PERSONAL_TASKS_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_personal_tasks_v1',
  holds: 'Personal task lists, tasks with notes, write receipts and recent plan changes',
  exported: false,
  why: 'This list belongs to a person on this server, not to the team',
  eraseTeam: eraseTeamPersonalTasks,
  eraseAccount: eraseAccountPersonalTasks,
}
