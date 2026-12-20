// The files a held change keeps beside the skill store's own (`mexerica-pending/`), erased with
// the team and with the person who made the change. A held new skill keeps its files in the
// skill itself, which the team's skills take with them.
import { isSkillsStoreConfigured, teamSkillsScope } from '@/lib/agent/skill-store/service'
import { requireSkillsStore } from '@/lib/agent/skill-store/service/shared'

import { dropKept, keptKey } from './edits'
import { skillApprovalStore } from './gate'

const notErased = () => new Error('Held skill files could not be erased')

export async function eraseTeamHeldFiles(teamId: string): Promise<void> {
  if (!isSkillsStoreConfigured()) return
  const scope = teamSkillsScope(teamId)
  const s3 = requireSkillsStore(scope)
  let failed = 0

  for (const object of await s3.listUnderPrefix(keptKey(scope, '')))
    await s3.deleteObject(object.key).catch(() => {
      failed += 1
    })
  if (failed > 0) throw notErased()
}

/** Drops every change the person made that still waits; what was approved stays the team's. */
export async function eraseAccountHeldEdits(userId: string): Promise<void> {
  const store = skillApprovalStore()

  for (const skill of await store.heldBy({ requestedBy: userId })) {
    if (!skill.edit) continue
    if (
      isSkillsStoreConfigured() &&
      (await dropKept(
        skill.scope,
        skill.edit.changed.map((file) => file.key),
      ))
    )
      throw notErased()
    await store.release(skill.scope, skill.name)
  }
}
