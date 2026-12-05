import { bool } from './env'

/** Skill packs from official sources, downloaded when a person installs them. Off unless set. */
export function mexericaSkillPacksConfig() {
  return { enabled: bool('MEXERICA_SKILL_PACKS', false) }
}
