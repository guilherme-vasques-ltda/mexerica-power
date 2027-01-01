import { bool, boundedInt, optional, optionalList, required } from './env'

const MAX_HOURS = 100_000

/** `team=hours` pairs: the hours a month each listed team may use. Any other team has none. */
function teamHours(): ReadonlyMap<string, number> {
  return new Map(
    optionalList('MEXERICA_CLOUD_WORK_TEAM_HOURS').map((pair) => {
      const [, team, hours] = /^([\w-]{1,64})=(\d{1,6})$/u.exec(pair) ?? []

      if (!team || Number(hours) > MAX_HOURS)
        throw new Error('MEXERICA_CLOUD_WORK_TEAM_HOURS must list team=hours pairs')

      return [team, Number(hours)] as const
    }),
  )
}

/**
 * Cloud computers this server orders for a team's work, on its own provider account. The provider
 * is configured apart from the switch: turned off, nothing starts, and what exists is still ended.
 * Price and daily limit are in millionths of a dollar and have no default, so none is assumed.
 */
export function mexericaCloudWorkConfig() {
  const enabled = bool('MEXERICA_CLOUD_WORK', false)
  const apiKey = optional('MEXERICA_BOAT_API_KEY')

  if (!apiKey) {
    if (enabled) throw new Error('MEXERICA_CLOUD_WORK needs MEXERICA_BOAT_API_KEY')

    return { enabled: false as const, provider: null }
  }
  const micros = { min: 1, max: 1_000_000_000_000 }

  required('MEXERICA_CLOUD_WORK_MICROS_PER_HOUR')
  required('MEXERICA_CLOUD_WORK_DAILY_MICROS')

  return {
    enabled,
    provider: {
      apiKey,
      serverId: required('MEXERICA_CLOUD_WORK_SERVER_ID'),
      size: optional('MEXERICA_CLOUD_WORK_SIZE') ?? 'default',
      microsPerHour: boundedInt('MEXERICA_CLOUD_WORK_MICROS_PER_HOUR', 1, micros),
      dailyMicros: boundedInt('MEXERICA_CLOUD_WORK_DAILY_MICROS', 1, micros),
      maxRunning: boundedInt('MEXERICA_CLOUD_WORK_MAX_RUNNING', 2, { min: 1, max: 100 }),
      teamHours: teamHours(),
    },
  }
}

export type CloudWorkProvider = NonNullable<ReturnType<typeof mexericaCloudWorkConfig>['provider']>
