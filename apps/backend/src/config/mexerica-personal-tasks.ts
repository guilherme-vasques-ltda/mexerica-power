import { bool, optionalList } from './env'

export function mexericaPersonalTasksConfig() {
  return {
    // On by default for every signed-in member of a team; set false to turn the area off.
    enabled: bool('MEXERICA_PERSONAL_TASKS_ENABLED', true),
    // Empty by default. When set, only these teamId:userId pairs may use the area.
    pilot: new Set(optionalList('MEXERICA_PERSONAL_TASKS_PILOT')),
  }
}
