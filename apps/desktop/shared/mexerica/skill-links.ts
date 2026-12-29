// Shared by the main process and the screens, so it imports nothing.
// Skill links (MEXERICA_SKILL_LINKS): where each skill installed or linked from
// GitHub comes from, how its person wants new versions handled, and the newest
// one the server's background check found. The server announces links on
// /teams/:teamId/mexerica-skill-links/capabilities; an old server answers 404
// and the Skills page shows nothing new.
export type LinkMode = 'notify' | 'off'

export type SkillLinkScope = 'team' | 'personal'

export const LINK_MODES: readonly LinkMode[] = ['notify', 'off']

export type SkillLinkUpdate = {
  latestCommit: string
  changes: { added: string[]; changed: string[]; removed: string[] }
  /** Scripts or binaries among the added and changed files. */
  executables: string[]
}

export type SkillLink = {
  name: string
  repo: string
  ref: string | null
  path: string
  commitSha: string
  /** Installed by a skill pack: its updates come through the pack. */
  fromPack: boolean
  mode: LinkMode
  update: SkillLinkUpdate | null
  skippedCommit?: string
  missing: boolean
  checkedAt: string | null
}

export type SkillLinkResult = {
  repo: string
  ref: string | null
  path: string
  commitSha: string
  upToDate: boolean
}

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []

/** Only a server that announces links turns them on; a missing key, an old server or an error leaves them off. */
export function parseSkillLinkCapabilities(value: unknown): boolean {
  return record(value)?.skillLinks === 1
}

function parseUpdate(value: unknown): SkillLinkUpdate | null {
  const entry = record(value)
  const changes = record(entry?.changes)

  if (typeof entry?.latestCommit !== 'string' || !changes) return null

  return {
    latestCommit: entry.latestCommit,
    changes: {
      added: strings(changes.added),
      changed: strings(changes.changed),
      removed: strings(changes.removed),
    },
    executables: strings(entry.executables),
  }
}

/** Links from the server, dropping any entry this app cannot read; an unknown mode reads as notify. */
export function parseSkillLinks(value: unknown): SkillLink[] {
  const links = record(value)?.links

  if (!Array.isArray(links)) return []

  return links.flatMap((item) => {
    const entry = record(item)

    if (
      typeof entry?.name !== 'string' ||
      typeof entry.repo !== 'string' ||
      typeof entry.commitSha !== 'string'
    )
      return []

    return [
      {
        name: entry.name,
        repo: entry.repo,
        ref: typeof entry.ref === 'string' ? entry.ref : null,
        path: typeof entry.path === 'string' ? entry.path : '',
        commitSha: entry.commitSha,
        fromPack: entry.fromPack === true,
        mode: LINK_MODES.includes(entry.mode as LinkMode) ? (entry.mode as LinkMode) : 'notify',
        update: parseUpdate(entry.update),
        ...(typeof entry.skippedCommit === 'string' ? { skippedCommit: entry.skippedCommit } : {}),
        missing: entry.missing === true,
        checkedAt: typeof entry.checkedAt === 'string' ? entry.checkedAt : null,
      },
    ]
  })
}

/** The source the link form sends: `owner/repo/folder#branch`, from a URL or the three fields. */
export function linkSource(repo: string, branch: string, folder: string): string {
  const trimmed = repo.trim()

  // A pasted github.com URL already says the branch and folder; the server reads it.
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  const parts = [trimmed, ...folder.split('/')].flatMap((part) => part.split('/')).filter(Boolean)
  const ref = branch.trim()

  return ref ? `${parts.join('/')}#${ref}` : parts.join('/')
}

/** One review per skill, tab and version: moving to another skill never keeps the last one's answer. */
export const linkReviewKey = (scope: SkillLinkScope, name: string, commit: string) =>
  JSON.stringify([scope, name, commit])
