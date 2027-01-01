// Which teams have each deliverables feature that keeps its own data (MEP-2645, MEP-2646).
import { config } from '@/config'

const reaches = (feature: { enabled: boolean; pilot: Set<string> }, teamId: string) =>
  config.mexericaProjectDeliverables &&
  feature.enabled &&
  (feature.pilot.size === 0 || feature.pilot.has(teamId))

export const deliverableShortcutsOn = (teamId: string) =>
  reaches(config.mexericaDeliverableShortcuts, teamId)

export const deliverableCorrectionsOn = (teamId: string) =>
  reaches(config.mexericaDeliverableCorrections, teamId)

/** What the server announces for a team whose project deliverables are on. */
export const deliverableCapabilities = (teamId: string) => ({
  ...(deliverableShortcutsOn(teamId) ? { deliverableShortcuts: 1 } : {}),
  ...(deliverableCorrectionsOn(teamId) ? { deliverableCorrections: 1 } : {}),
})
