import type { SkillAlerts, SkillDecision } from '../../../shared/mexerica/skill-alerts.ts'
import type { SkillScope } from '../../../shared/types/plan-types.ts'

/** Installed skills that need a decision, in the Desktop window API. */
export type SkillAlertsWindowApi = {
  mexericaSkillAlerts(teamId: string, scope: SkillScope): Promise<SkillAlerts>
  mexericaSkillAlertDecide(
    teamId: string,
    scope: SkillScope,
    name: string,
    digest: string,
    decision: SkillDecision,
  ): Promise<{ ok: true }>
}
