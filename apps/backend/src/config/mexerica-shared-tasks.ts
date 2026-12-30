import { bool, optional } from './env'

const id = /^[0-9a-f]{24}$/u

export function parseSharedTaskPairs(raw?: string) {
  const pairs = new Map<string, readonly [string, string]>()

  if (!raw) return pairs
  for (const line of raw.split(',')) {
    const [team, one, two, extra] = line.trim().split(':')

    if (
      !team ||
      !one ||
      !two ||
      extra !== undefined ||
      ![team, one, two].every((value) => id.test(value)) ||
      one === two ||
      pairs.has(team)
    )
      return new Map<string, readonly [string, string]>()
    pairs.set(team, [one, two])
  }

  return pairs
}

export function mexericaSharedTasksConfig() {
  const read = bool('MEXERICA_SHARED_TASKS_READ', false)
  const allowTeamMembers = bool('MEXERICA_SHARED_TASKS_TEAM_MEMBERS', false)
  const pairs = optional('MEXERICA_SHARED_TASKS_PAIRS')
  const pilot = optional('MEXERICA_WORKFLOW_QUESTION_PILOT_TEAM')

  return {
    read,
    write: read && bool('MEXERICA_SHARED_TASKS_WRITE', false),
    teamMembers: read && allowTeamMembers && !pairs,
    pairs: parseSharedTaskPairs(pairs),
    ...(pilot && id.test(pilot) ? { questionPilotTeam: pilot } : {}),
  }
}
