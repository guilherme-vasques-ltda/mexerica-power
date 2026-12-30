import { bool, optionalList } from './env'

export function mexericaPersonalTasksConfig() {
  return {
    // On by default for every signed-in member of a team; set false to turn the area off.
    enabled: bool('MEXERICA_PERSONAL_TASKS_ENABLED', true),
    // Time set aside in the Agenda for a task (MEP-714). On by default; false turns only it off.
    blocks: bool('MEXERICA_PERSONAL_TASKS_BLOCKS', true),
    completionNotices: bool('MEXERICA_TASK_COMPLETION_NOTICES', true),
    // Empty by default. When set, only these teamId:userId pairs may use the area.
    pilot: new Set(optionalList('MEXERICA_PERSONAL_TASKS_PILOT')),
  }
}
