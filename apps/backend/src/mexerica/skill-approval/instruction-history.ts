import { skillRevision, teamOfSkillScope } from './policy'

import type {
  CompleteSkillMutationInput,
  SkillRecord,
} from '@/lib/agent/skill-store/metadata-types'

// Only the replaced instructions are retained. The package digest excludes the entry,
// so even an attachment edited in place requires a fresh proposal by hand.
const KEEP = 10
const LIMIT = 100_000

export type InstructionVersion = { revision: number; text: string; attachments: string }

export function attachmentRevision(etags: Record<string, string>, key: string) {
  const files = { ...etags }

  delete files[key]

  return skillRevision(files)
}

/** This is part of the same optimistic update as the revision number. Nothing in the
 * append-only audit events or ordinary metadata responses contains the text. */
export function instructionHistory(current: SkillRecord | null, input: CompleteSkillMutationInput) {
  const key = `skills/${input.skillName}/SKILL.md`
  const after = input.afterEtags

  if (!teamOfSkillScope(input.scope) || input.recordStatus !== 'active' || !after?.[key]) return {}

  if (!current || input.createdNew || current.status !== 'active')
    return { packageRevision: skillRevision(after) }
  const previous = current.instructions ?? []
  const before = input.beforeEtags
  const old = input.previousInstructions
  const eligible =
    input.status === 'applied' &&
    current.scan &&
    before?.[key] &&
    current.packageRevision === skillRevision(before) &&
    before[key] !== after[key] &&
    old &&
    old.length <= LIMIT &&
    Buffer.from(old.toString('utf8')).equals(old)

  return {
    packageRevision: skillRevision(after),
    instructions: eligible
      ? [
          {
            revision: current.revision,
            text: old.toString('utf8'),
            attachments: attachmentRevision(before, key),
          },
          ...previous.slice(0, KEEP - 1),
        ]
      : previous,
  }
}
