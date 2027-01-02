// Skill packs (MEXERICA_SKILL_PACKS): skills downloaded from an official source
// we list, at the commit the person reviews. The server announces packs on
// /teams/:teamId/mexerica-skill-packs/capabilities; an old server answers 404
// and the Skills page shows nothing new.
import type {
  GithubSkillCandidate,
  GithubSkillUpdate,
  SkillScope,
} from '../../../shared/types/plan-types.ts'

export type SkillPackScope = SkillScope

export type InstalledPackSkill = {
  name: string
  path: string
  commitSha: string
  installedAt: string
}

export type SkillPack = {
  id: string
  repo: string
  title: string
  publisher: string
  description: { en: string; 'pt-BR'?: string }
  homepage: string
  license: string
  installed: InstalledPackSkill[]
  /** Found by the server's background check; absent on a server without it. */
  update?: { latestCommit: string; names: string[]; checkedAt: string } | null
  /** False when this person may not delete these skills; Remove is then hidden. */
  canRemove?: boolean
}

export type SkillPackNotice = {
  id: string
  teamId: string
  packId: string
  title: string
  latestCommit: string
  count: number
}

export type SkillPackCandidate = GithubSkillCandidate & { executables: string[] }

export type SkillPackPreview = Omit<SkillPack, 'installed' | 'license'> & {
  commitSha: string
  license: { spdx: string; file: string | null; text: string | null; matches: boolean }
  skills: SkillPackCandidate[]
  truncated: boolean
  /** Names this preview; the install that follows sends it back. */
  reviewId: string
}

export type SkillPackUpdate = GithubSkillUpdate & { executables: string[] }

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

/** Only a server that announces packs turns them on; a missing key, an old server or an error leaves them off. */
export function parseSkillPackCapabilities(value: unknown): boolean {
  return record(value)?.skillPacks === 1
}

/** Packs from the server, dropping any entry this app cannot read. */
export function parseSkillPacks(value: unknown): SkillPack[] {
  const packs = record(value)?.packs

  if (!Array.isArray(packs)) return []

  return packs.filter((pack): pack is SkillPack => {
    const entry = record(pack)

    return (
      typeof entry?.id === 'string' &&
      typeof entry.repo === 'string' &&
      typeof entry.title === 'string' &&
      Array.isArray(entry.installed)
    )
  })
}

/** Notices the server has not shown this person yet; anything unreadable is dropped. */
export function parseSkillPackNotices(value: unknown): SkillPackNotice[] {
  const notices = record(value)?.notices

  if (!Array.isArray(notices)) return []

  return notices.filter((notice): notice is SkillPackNotice => {
    const entry = record(notice)

    return (
      typeof entry?.id === 'string' &&
      typeof entry.teamId === 'string' &&
      typeof entry.title === 'string' &&
      typeof entry.latestCommit === 'string' &&
      typeof entry.count === 'number'
    )
  })
}

/** Skills one install or update may name, as the server allows. */
export const MAX_PACK_NAMES = 50

/** An update the person can apply now. A skill edited here is local content: the pack never replaces it. */
export const updatable = (update: SkillPackUpdate) =>
  update.status === 'update_available' &&
  !update.problem &&
  !update.edited &&
  Boolean(update.latestCommit)

/** How many installed skills of the pack have an update waiting. */
export const pendingUpdates = (pack: SkillPack): number => pack.update?.names.length ?? 0

/** The version a person sees: the short commit of the newest install. */
export function installedVersion(pack: SkillPack): string | null {
  const newest = [...pack.installed].sort((a, b) => b.installedAt.localeCompare(a.installedAt))[0]

  return newest ? newest.commitSha.slice(0, 7) : null
}

/** The pack's description in the app's language, English otherwise. */
export function packDescription(pack: Pick<SkillPack, 'description'>, locale: string): string {
  return (locale === 'pt-BR' ? pack.description['pt-BR'] : undefined) ?? pack.description.en
}

/** The folder a skill sits in inside the pack, e.g. "engineering" or "in-progress". */
export function skillCategory(path: string): string | null {
  const parts = path.split('/')

  return parts.length >= 2 ? (parts.at(-2) ?? null) : null
}

/** Skills that can be installed and are not in-progress, picked by default. */
export function defaultPackSelection(preview: SkillPackPreview): string[] {
  return preview.skills
    .filter((skill) => !skill.problem && skillCategory(skill.path) !== 'in-progress')
    .map((skill) => skill.name)
    .slice(0, MAX_PACK_NAMES)
}
