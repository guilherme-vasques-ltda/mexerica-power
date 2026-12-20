import { getSkillManifest } from '@/lib/agent/skill-store/service'

import { heldSkillNames } from './gate'

/** What a Bot is told when its change waits for an administrator. */
export const HELD_EDIT_NOTE =
  'Saved as a new version that waits for a team administrator to approve it. Until then the approved version keeps running; tell the user.'

/** The skills a Bot is told about: a held one waits for an administrator and is left out. */
export async function listedSkillManifest(scope: string) {
  const [manifest, held] = await Promise.all([getSkillManifest(scope), heldSkillNames(scope)])

  return { ...manifest, skills: manifest.skills.filter((skill) => !held.has(skill.name)) }
}
