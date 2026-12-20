import { getSkillManifest } from '@/lib/agent/skill-store/service'

import { heldSkillNames } from './gate'

/** The skills a Bot is told about: a held one waits for an administrator and is left out. */
export async function listedSkillManifest(scope: string) {
  const [manifest, held] = await Promise.all([getSkillManifest(scope), heldSkillNames(scope)])

  return { ...manifest, skills: manifest.skills.filter((skill) => !held.has(skill.name)) }
}
