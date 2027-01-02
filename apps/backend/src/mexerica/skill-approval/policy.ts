// What a team does with a new team skill (MEP-1310): use it at once (allow, the default and
// the behaviour before this existed), hold it until an administrator approves it, or refuse it.
import { createHash } from 'node:crypto'

import { byCodeUnit } from '@/lib/agent/sort-order'

export const SKILL_POLICIES = ['allow', 'require_approval', 'block'] as const

export type SkillPolicy = (typeof SKILL_POLICIES)[number]

export const DEFAULT_SKILL_POLICY: SkillPolicy = 'allow'

/** A kept file of a held edit: the bytes stay out of the skill until it is approved. */
export type HeldEditFile = { key: string; size: number; etag: string }

/**
 * A member's change to an approved team skill. The approved files keep running and reaching
 * Bots; the changed ones wait aside until an administrator approves the edit.
 */
export type HeldEdit = {
  restoredFrom?: number
  /** The approved files the edit was made on, keys relative to the scope. */
  base: { key: string; etag: string }[]
  changed: HeldEditFile[]
  removed: string[]
}

/** A skill waiting for an administrator; it never runs and never reaches a Bot meanwhile. */
export type HeldSkill = {
  scope: string
  teamId: string
  name: string
  /** Who saved it; null once that account is erased. */
  requestedBy: string | null
  source: string
  requestedAt: Date
  /** The conversation where an Agent proposed it; unset when a person saved it. */
  conversationId?: string
  /** Set when an approved skill was changed; a new skill has none. */
  edit?: HeldEdit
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
