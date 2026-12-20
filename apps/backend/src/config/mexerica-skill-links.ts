import { bool } from './env'

/** Skills linked to their GitHub source: background checks for new versions. On unless set to false. */
export function mexericaSkillLinksConfig() {
  return { enabled: bool('MEXERICA_SKILL_LINKS', true) }
}
