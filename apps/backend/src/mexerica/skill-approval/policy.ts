// What a team does with a new team skill (MEP-1310): use it at once (allow, the default and
// the behaviour before this existed), hold it until an administrator approves it, or refuse it.
import { createHash } from 'node:crypto'

import { byCodeUnit } from '@/lib/agent/sort-order'

export const SKILL_POLICIES = ['allow', 'require_approval', 'block'] as const

export type SkillPolicy = (typeof SKILL_POLICIES)[number]

export const DEFAULT_SKILL_POLICY: SkillPolicy = 'allow'

/** A skill waiting for an administrator; it never runs and never reaches a Bot meanwhile. */
export type HeldSkill = {
  scope: string
  teamId: string
  name: string
  /** Who saved it; null once that account is erased. */
  requestedBy: string | null
  source: string
  requestedAt: Date
}

export const isSkillPolicy = (value: unknown): value is SkillPolicy =>
  (SKILL_POLICIES as readonly unknown[]).includes(value)

/** The team of a team store (`teams/<team>`); personal and global stores have no policy. */
export function teamOfSkillScope(scope: string): string | null {
  return /^teams\/([^/]+)$/.exec(scope)?.[1] ?? null
}

/** Names one exact version of a skill's files, so an approval covers only what was reviewed. */
export function skillRevision(etags: Record<string, string>): string {
  const hash = createHash('sha256')

  for (const key of Object.keys(etags).sort(byCodeUnit)) hash.update(`${key}\0${etags[key]}\0`)

  return hash.digest('hex')
}
