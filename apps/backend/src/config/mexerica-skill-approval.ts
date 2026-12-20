import { bool } from './env'

/** A team's policy for new team skills: allow, ask an administrator, or block. On unless set to false. */
export function mexericaSkillApprovalConfig() {
  return { enabled: bool('MEXERICA_SKILL_APPROVAL', true) }
}
