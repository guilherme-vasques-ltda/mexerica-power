// Shared by the main process and the screens.
// Discover (MEXERICA_SKILLS_DISCOVER): skills found on skills.sh through the
// server, and the preview of one straight from its author's GitHub repository
// before it is installed. The server announces it on
// /teams/:teamId/mexerica-skills-discover/capabilities; an old server answers
// 404 and the Skills page shows nothing new.
import { parseSkillNotes } from './skill-verdict.ts'

import type { CheckedSkill } from './skill-verdict.ts'

export type DiscoverScope = 'team' | 'personal'

export type DiscoverSkill = {
  /** `owner/repo/skill`, as skills.sh names it. */
  id: string
  name: string
  repo: string
  installs: number
  stars: number | null
  description: string | null
  url: string
}

export type DiscoverPreview = {
  repo: string
  commitSha: string
  /** The source the plain GitHub install receives. */
  source: string
  skill: CheckedSkill & {
    description: string | null
    fileCount: number
    totalBytes: number
  }
  files: string[]
  executables: string[]
  license: string | null
}

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []

const count = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0

/** The categories this app has names for. */
export const DISCOVER_CATEGORIES = [
  'popular',
  'engineering',
  'design',
  'documents',
  'research',
  'browser',
  'video',
  'marketing',
  'data',
] as const

export type DiscoverCategory = (typeof DISCOVER_CATEGORIES)[number]

/** The offered categories this app has names for, in the server's order. */
export const namedCategories = (offered: string[]): DiscoverCategory[] =>
  offered.filter((key): key is DiscoverCategory =>
    (DISCOVER_CATEGORIES as readonly string[]).includes(key),
  )

/** The categories the server offers, or null when it does not offer Discover. */
export function parseDiscoverCapabilities(value: unknown): string[] | null {
  const entry = record(value)

  return entry?.skillsDiscover === 1 ? strings(entry.categories) : null
}

/** Skills from the server, dropping any entry this app cannot read. */
export function parseDiscoverSkills(value: unknown): DiscoverSkill[] {
  const skills = record(value)?.skills

  if (!Array.isArray(skills)) return []

  return skills.flatMap((item) => {
    const entry = record(item)

    if (typeof entry?.id !== 'string' || typeof entry.repo !== 'string') return []

    return [
      {
        id: entry.id,
        name: typeof entry.name === 'string' && entry.name ? entry.name : entry.id,
        repo: entry.repo,
        installs: count(entry.installs),
        stars: typeof entry.stars === 'number' ? count(entry.stars) : null,
        description: typeof entry.description === 'string' ? entry.description : null,
        url: typeof entry.url === 'string' && entry.url.startsWith('https://') ? entry.url : '',
      },
    ]
  })
}

/** The preview, or null when the answer cannot be trusted to show what would be installed. */
export function parseDiscoverPreview(value: unknown): DiscoverPreview | null {
  const entry = record(value)
  const skill = record(entry?.skill)

  if (
    typeof entry?.repo !== 'string' ||
    typeof entry.source !== 'string' ||
    typeof entry.commitSha !== 'string' ||
    !/^[0-9a-f]{40}$/.test(entry.commitSha) ||
    typeof skill?.name !== 'string'
  )
    return null
  const problem = record(skill.problem)

  return {
    repo: entry.repo,
    commitSha: entry.commitSha,
    source: entry.source,
    skill: {
      name: skill.name,
      description: typeof skill.description === 'string' ? skill.description : null,
      fileCount: count(skill.fileCount),
      totalBytes: count(skill.totalBytes),
      problem:
        problem && typeof problem.code === 'string'
          ? {
              code: problem.code,
              message: typeof problem.message === 'string' ? problem.message : '',
              ...(typeof problem.reason === 'string' && { reason: problem.reason }),
            }
          : null,
      notes: parseSkillNotes(skill.notes),
      askable: skill.askable === true,
    },
    files: strings(entry.files),
    executables: strings(entry.executables),
    license: typeof entry.license === 'string' ? entry.license : null,
  }
}

/** "12.3k" style counts for the cards. */
export function compactCount(value: number): string {
  if (value < 1000) return String(value)
  if (value < 1_000_000) return `${(value / 1000).toFixed(value < 10_000 ? 1 : 0)}k`

  return `${(value / 1_000_000).toFixed(1)}M`
}
