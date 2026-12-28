import { config } from '@/config'

/** Whether this person uses My tasks in this team: the area is on and the pilot, if any, has them. */
export const personalTasksEnabled = ({ teamId, userId }: { teamId: string; userId: string }) =>
  Boolean(config.auth.jwtSecret) &&
  config.mexericaPersonalTasks.enabled &&
  (config.mexericaPersonalTasks.pilot.size === 0 ||
    config.mexericaPersonalTasks.pilot.has(`${teamId}:${userId}`))
