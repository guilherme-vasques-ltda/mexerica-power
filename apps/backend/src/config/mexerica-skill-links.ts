import { bool } from './env'

export const mexericaSkillsConfig = () => ({
  /** Skills linked to their GitHub source: background checks for new versions. On unless set to false. */
  mexericaSkillLinks: { enabled: bool('MEXERICA_SKILL_LINKS', true) },
  /** Try a skill: the same requests answered with it and without it. On unless set to false. */
  mexericaSkillTrial: bool('MEXERICA_SKILL_TRIAL', true),
})
