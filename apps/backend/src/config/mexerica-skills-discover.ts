import { bool } from './env'

/** The Discover catalog on the Skills page, searched on skills.sh through this server. On unless set to false. */
export function mexericaSkillsDiscoverConfig() {
  return { enabled: bool('MEXERICA_SKILLS_DISCOVER', true) }
}
