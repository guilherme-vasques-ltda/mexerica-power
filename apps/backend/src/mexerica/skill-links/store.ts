// What the Skills page knows about each skill linked to GitHub: how its person
// wants new versions handled, and the newest version the background check found.
import { skillOriginId } from '@/lib/agent/skill-store/github/origin'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

export const LINK_MODES = ['notify', 'off'] as const
export type LinkMode = (typeof LINK_MODES)[number]

export type LinkChanges = { added: string[]; changed: string[]; removed: string[] }

export type LinkUpdate = {
  latestCommit: string
  changes: LinkChanges
  /** Scripts or binaries among the added and changed files. */
  executables: string[]
  /** Hash of the folder at `latestCommit`; absent on answers stored before it was kept. */
  content?: string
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
  /** That version's folder: a commit that leaves it as it is brings nothing new. */
  skippedContent?: string | null
  skippedAt?: Date
  /** The version a person last opened to review. */
  offered?: { commit: string; content: string }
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

/** Whether the person passed over this version, at this commit or at one with the same files. */
export const skips = (
  link: Pick<SkillLink, 'skippedCommit' | 'skippedContent'>,
  commit: string,
  content: string | null | undefined,
) => link.skippedCommit === commit || (!!content && link.skippedContent === content)

/** The update to show, or null when there is none or the person skipped it. */
export function pendingUpdate(link: SkillLink | null | undefined): LinkUpdate | null {
  const update = link?.update ?? null

  return update && !skips(link!, update.latestCommit, update.content) ? update : null
}

export async function saveLink(
  scope: string,
  name: string,
  fields: Partial<Omit<SkillLink, '_id' | 'scope' | 'teamId' | 'name'>>,
): Promise<void> {
  const teamId = teamOfScope(scope)

  if (!teamId) throw new AppError(400, 'invalid_input', 'Unknown skill scope')
  await skillLinks().updateOne(
    { _id: linkId(scope, name) },
    { $set: fields, $setOnInsert: { scope, teamId, name } },
    { upsert: true },
  )
}
