// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { getSkillRecord } from '@/lib/agent/skill-store/metadata'
import { AppError } from '@/lib/errors'
import { locks } from '@/mexerica/skill-packs/locks'
import { holdSkills } from '@/mexerica/skill-packs/pack-writes'

import { archivedSkillNames } from './version'

const managedScope = /^teams\/[a-f0-9]{24}(?:\/users\/[a-f0-9]{24})?$/u

/**
 * The outer pack lock covers GitHub lineage and pack management. The content
 * lock also covers low-level writers such as approval, admin and Agent imports.
 * When both are necessary they are always taken in that order.
 */
export function holdSkillContent(scope: string, name: string): Promise<AsyncDisposable> {
  return holdSkills(`skill-content/${scope}`, [name], { locks })
}

export async function guardSkillContent(scope: string, name: string): Promise<AsyncDisposable> {
  if (!managedScope.test(scope)) return { [Symbol.asyncDispose]: async () => {} }
  const held = await holdSkillContent(scope, name)

  try {
    await assertSkillUnarchived(scope, name)
  } catch (error) {
    await held[Symbol.asyncDispose]()
    throw error
  }

  return held
}

const skillArchived = () =>
  new AppError(409, 'skill_archived', 'Restore this skill before changing it')

export async function assertSkillUnarchived(scope: string, name: string): Promise<void> {
  if ((await getSkillRecord(scope, name))?.archive?.archived) throw skillArchived()
}

export async function assertSkillsUnarchived(scope: string, names: string[]): Promise<void> {
  if ((await archivedSkillNames(scope, names)).size) throw skillArchived()
}
