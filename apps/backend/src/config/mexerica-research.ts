import { bool, boundedInt } from './env'

/**
 * Web research for Bots on each person's own Exa or Firecrawl key (MEP-1598). On unless
 * `MEXERICA_RESEARCH` is false, and nothing happens until a person saves a key; while on, the Bots'
 * automatic search chain (MEXERICA_WEBSEARCH) is not offered, so there is one way out.
 */
export type MexericaResearchSettings = {
  enabled: boolean
  corrections?: boolean
  driveSourceWatches?: boolean
  /** Searches and page reads one Bot may make in one turn. */
  callsPerTurn: number
  /** Searches and page reads one Bot may make per day (UTC). */
  callsPerDay: number
}

export function mexericaResearchConfig(): MexericaResearchSettings {
  return {
    enabled: bool('MEXERICA_RESEARCH', true),
    corrections: bool('MEXERICA_RESEARCH_CORRECTIONS', true),
    driveSourceWatches: bool('MEXERICA_DRIVE_SOURCE_WATCHES', true),
    callsPerTurn: boundedInt('MEXERICA_RESEARCH_CALLS_PER_TURN', 10, { min: 1, max: 100 }),
    callsPerDay: boundedInt('MEXERICA_RESEARCH_CALLS_PER_DAY', 50, { min: 1, max: 1000 }),
  }
}
