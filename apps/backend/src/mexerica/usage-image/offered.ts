import { config } from '@/config'

export function usageImageFor(teamId: string): boolean {
  const { enabled, teams } = config.mexericaUsageImage

  return enabled && (!teams.length || teams.includes(teamId))
}
