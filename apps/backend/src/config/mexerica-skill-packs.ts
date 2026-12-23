import { bool } from './env'

/** Skill packs from official sources, downloaded when a person installs them. On unless set to false. */
export function mexericaSkillPacksConfig() {
  return { enabled: bool('MEXERICA_SKILL_PACKS', true) }
}
