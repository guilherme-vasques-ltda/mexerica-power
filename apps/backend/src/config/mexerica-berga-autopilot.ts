// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { bool, optional, optionalList } from './env'

/**
 * Berga Autopilot background scheduler and bounded autonomous nudges. Both server capabilities
 * are enabled by default while each member's schedule and autonomous mode remain strictly opt-in;
 * setting either flag to false acts as a process-wide kill switch.
 */
export function mexericaBergaAutopilotConfig() {
  return {
    schedulerEnabled: bool('MEXERICA_BERGA_AUTOPILOT_SCHEDULER', true),
    autonomousEnabled: bool('MEXERICA_BERGA_AUTOPILOT_AUTO', true),
    /** Berga's Director mode: on for each member by default; false turns it off on this server. */
    directorEnabled: bool('MEXERICA_BERGA_DIRECTOR', true),
    /** The team's and each person's guide for choosing an AI when Berga delegates (MEP-1304). */
    delegationGuideEnabled: bool('MEXERICA_BERGA_DELEGATION_GUIDE', true),
  }
}

/** Direct decision providers have separate credentials and an explicit list of eligible owners. */
export function directorDecisionKeys(userId: string) {
  if (!optionalList('MEXERICA_DIRECTOR_DECISION_USERS').includes(userId)) return {}

  return {
    gemini: optional('MEXERICA_DIRECTOR_GEMINI_API_KEY'),
    jev: optional('MEXERICA_DIRECTOR_JEV_API_KEY'),
  }
}
