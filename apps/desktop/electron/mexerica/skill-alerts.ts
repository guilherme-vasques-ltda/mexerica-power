import { parseSkillAlerts } from '../../shared/mexerica/skill-alerts.ts'
import { call } from '../atlas/client'

import type { SkillAlerts, SkillDecision } from '../../shared/mexerica/skill-alerts.ts'
import type { SkillLinkScope as SkillScope } from '../../shared/mexerica/skill-links.ts'

const route = (teamId: string, tail: string, scope: SkillScope) =>
  `/teams/${encodeURIComponent(teamId)}/mexerica-skill-alerts${tail}${scope === 'personal' ? '?scope=personal' : ''}`

/** None from an old server; any other failure is an error, so a mark already shown stays. */
async function readSkillAlerts(teamId: string, scope: SkillScope): Promise<SkillAlerts> {
  let old = false

  try {
    return parseSkillAlerts(
      await call('GET', route(teamId, '', scope), undefined, {
        onHttpError: (status) => {
          old = status === 404
        },
      }),
    )
  } catch (error) {
    if (old) return { canDecide: false, alerts: [] }
    throw error
  }
}

/** The IPC channels of skill alerts, spread into main.ts's (main-channels.ts). */
export const skillAlertChannels = {
  'mexerica:skillAlerts': (_e: unknown, teamId: string, scope: SkillScope) =>
    readSkillAlerts(teamId, scope),
  'mexerica:skillAlertDecide': (
    _e: unknown,
    teamId: string,
    scope: SkillScope,
    name: string,
    digest: string,
    decision: SkillDecision,
  ) => call('POST', route(teamId, '/decide', scope), { name, digest, decision }, { retry: false }),
}
