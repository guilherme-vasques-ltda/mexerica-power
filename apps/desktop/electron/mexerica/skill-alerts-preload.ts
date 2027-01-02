import { ipcRenderer } from 'electron'

import type { SkillDecision } from '../../shared/mexerica/skill-alerts.ts'
import type { SkillLinkScope as SkillScope } from '../../shared/mexerica/skill-links.ts'

/** Installed skills that need a decision, asked of main, which holds the sign-in. */
export const skillAlertsPreloadApi = {
  mexericaSkillAlerts: (teamId: string, scope: SkillScope) =>
    ipcRenderer.invoke('mexerica:skillAlerts', teamId, scope),
  mexericaSkillAlertDecide: (
    teamId: string,
    scope: SkillScope,
    name: string,
    digest: string,
    decision: SkillDecision,
  ) => ipcRenderer.invoke('mexerica:skillAlertDecide', teamId, scope, name, digest, decision),
}
