// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { readdir } from 'node:fs/promises'

import { getBuiltinSkillsDirectory } from '@/lib/agent/skill-store/inject'
import { skillPackageEtags, skillObjectKeyForName } from '@/lib/agent/skill-store/service'
import { byCodeUnit } from '@/lib/agent/sort-order'

export type UpdateImpact = 'personal' | 'team' | 'same-name-team' | 'builtin' | 'unknown'

/** The affected library and the version of any team copy the review used. No files are exposed. */
export async function updateImpact(scope: string, name: string) {
  const team = /^(teams\/[^/]+)(\/users\/[^/]+)?$/u.exec(scope)

  try {
    if (!team) return { kind: 'unknown' as const }
    if (
      (await readdir(getBuiltinSkillsDirectory(), { withFileTypes: true })).some(
        (entry) => entry.isDirectory() && entry.name === name,
      )
    )
      return { kind: 'builtin' as const }
    if (!team[2]) return { kind: 'team' as const }

    const files = await skillPackageEtags(team[1]!, name)
    const hasInstructions = Object.hasOwn(files, skillObjectKeyForName(name, 'SKILL.md'))

    return {
      kind: hasInstructions ? ('same-name-team' as const) : ('personal' as const),
      teamFiles: Object.entries(files).sort(([one], [other]) => byCodeUnit(one, other)),
    }
  } catch {
    return { kind: 'unknown' as const }
  }
}
