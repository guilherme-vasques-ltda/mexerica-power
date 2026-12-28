// What the Skills page knows about each skill linked to GitHub: how its person
// wants new versions handled, and the newest version the background check found.
import { skillOriginId } from '@/lib/agent/skill-store/github/origin'
import { db } from '@/lib/db'

export const LINK_MODES = ['notify', 'off'] as const
export type LinkMode = (typeof LINK_MODES)[number]

export type LinkChanges = { added: string[]; changed: string[]; removed: string[] }

export type LinkUpdate = {
  latestCommit: string
  changes: LinkChanges
  /** Scripts or binaries among the added and changed files. */
  executables: string[]
}

/** What a comparison was made from: the same values give the same answer again. */
export type CheckedFor = {
  /** `COMPARE_RULES` of the server that compared. */
  rules: number
  commit: string
  path: string
  contentHash: string
}

export type SkillLink = {
  /** The skill's origin id: `<scope>/skills/<name>`. */
  _id: string
  scope: string
  teamId: string
  name: string
  /** Absent means `notify`, the default. */
  mode?: LinkMode
  update?: LinkUpdate | null
  /** A version the person chose to pass over; a newer one is news again. */
  skippedCommit?: string | null
  /** The source folder is gone at the newest commit. */
  missing?: boolean
  checkedAt?: Date
  /** What `update` and `missing` came from; absent or null when no files were compared. */
  checkedFor?: CheckedFor | null
}

export const skillLinks = () => db().collection<SkillLink>('mexerica_skill_links')

export const teamOfScope = (scope: string) =>
  /^teams\/([0-9a-f]{24})(?:\/|$)/.exec(scope)?.[1] ?? null

export const linkId = skillOriginId

/** A mode this server does not know (from a newer one) reads as `notify`. */
export function modeOf(link: Pick<SkillLink, 'mode'> | null | undefined): LinkMode {
  const mode: unknown = link?.mode

  return mode === 'off' ? 'off' : 'notify'
}

/** The update to show, or null when there is none or the person skipped it. */
export function pendingUpdate(link: SkillLink | null | undefined): LinkUpdate | null {
  const update = link?.update ?? null

  return update && update.latestCommit !== link?.skippedCommit ? update : null
}
