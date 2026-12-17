import { optionalList } from './env'

export function mexericaPersonalTasksConfig() {
  return {
    // Empty by default. Each entry explicitly enrolls one team and its signed-in user.
    pilot: new Set(optionalList('MEXERICA_PERSONAL_TASKS_PILOT')),
  }
}
