// The outside calls the Discover catalog makes, each cached on this server:
// skills.sh's open search (the one its own CLI uses), a skill's description from
// its SKILL.md on GitHub, and a repository's stars from the GitHub API. Every
// answer is read with a size limit, and any failure reads as "unknown".
import { pinnedFetch } from '@/lib/net/safe-outbound'

import { readLimited } from '../skill-packs/github'

import { ttlCache } from './cache'

export type SkillsShHit = {
  /** `owner/repo/skill` for a GitHub source. */
  id: string
  source: string
  skillId: string
  name: string
  installs: number
}

const SEARCH_TTL = 60 * 60 * 1000
const DAY = 24 * 60 * 60 * 1000
const searches = ttlCache<SkillsShHit[]>(SEARCH_TTL, 500)
const descriptions = ttlCache<string | null>(DAY, 5000)
const stars = ttlCache<number | null>(DAY, 2000)

const REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/
const SKILL = /^[A-Za-z0-9._-]{1,128}$/

/** Only entries whose source is a GitHub repository can be installed; the rest are dropped. */
export function parseHits(value: unknown): SkillsShHit[] {
  const skills = (value as { skills?: unknown } | null)?.skills

  if (!Array.isArray(skills)) return []

  return skills.flatMap((item) => {
    const s = item as Record<string, unknown>
    const source = typeof s.source === 'string' ? s.source : ''
    const skillId = typeof s.skillId === 'string' ? s.skillId : ''

    if (!REPO.test(source) || !SKILL.test(skillId)) return []

    return [
      {
        id: `${source}/${skillId}`,
        source,
        skillId,
        name: typeof s.name === 'string' && s.name ? s.name.slice(0, 128) : skillId,
        installs: typeof s.installs === 'number' && s.installs >= 0 ? Math.floor(s.installs) : 0,
      },
    ]
  })
}

/** The answer's status and its text, null when refused, empty or over `limit`; status 0 when none came. */
async function ask(url: string, limit: number, headers: Record<string, string> = {}) {
  try {
    const response = await pinnedFetch(url, {
      headers: { 'user-agent': 'mexerica-skills-discover', ...headers },
      signal: AbortSignal.timeout(10_000),
    })
    const text = response.ok ? await readLimited(response, limit) : null

    return { status: response.status, text: text || null }
  } catch {
    return { status: 0, text: null }
  }
}

/** skills.sh search, cached for an hour per query; null when skills.sh did not answer. */
export async function searchSkillsSh(query: string, limit: number): Promise<SkillsShHit[] | null> {
  const key = `${query.toLowerCase()}|${String(limit)}`
  const cached = searches.get(key)

  if (cached) return cached
  const url = `https://skills.sh/api/search?q=${encodeURIComponent(query)}&limit=${String(limit)}`
  const { text } = await ask(url, 512 * 1024, { accept: 'application/json' })

  if (!text) return null
  try {
    const hits = parseHits(JSON.parse(text))

    searches.set(key, hits)

    return hits
  } catch {
    return null
  }
}

/** The `description` in a SKILL.md frontmatter, as plain text of at most 300 characters. */
export function frontmatterDescription(markdown: string): string | null {
  const frontmatter = /^---\r?\n([\s\S]{0,8000}?)\r?\n---/.exec(markdown)?.[1]
  const line = frontmatter
    ?.split(/\r?\n/)
    .find((entry) => entry.startsWith('description:'))
    ?.slice('description:'.length)
    .trim()
    .replace(/^["']|["']$/g, '')

  return line ? line.slice(0, 300) : null
}

/** Folders a skill usually sits in; the first that has a SKILL.md wins. */
const LAYOUTS = (skill: string) => [`skills/${skill}`, skill, `.claude/skills/${skill}`]

/**
 * The skill's description from its SKILL.md on the default branch, cached for a day. When GitHub
 * failed to say whether a folder has one, the answer is kept for an hour only, like the stars'.
 */
export async function skillDescription(hit: SkillsShHit): Promise<string | null> {
  const cached = descriptions.get(hit.id)

  if (cached !== undefined) return cached
  let found: string | null = null
  let certain = true

  for (const folder of LAYOUTS(hit.skillId)) {
    const { status, text } = await ask(
      `https://raw.githubusercontent.com/${hit.source}/HEAD/${folder}/SKILL.md`,
      64 * 1024,
    )

    if (text) {
      found = frontmatterDescription(text)
      break
    }
    if (status !== 200 && status !== 404) certain = false
    // No answer, or a limit on this server: the other folders would only wait for the same.
    if (status === 0 || status === 429) break
  }
  descriptions.set(hit.id, found, certain ? Date.now() : Date.now() - DAY + SEARCH_TTL)

  return found
}

function starsIn(text: string | null): number | null {
  try {
    const value = text
      ? (JSON.parse(text) as { stargazers_count?: unknown }).stargazers_count
      : null

    return typeof value === 'number' ? value : null
  } catch {
    return null
  }
}

/** The repository's stars, cached for a day; null when GitHub did not say (it limits anonymous calls). */
export async function repoStars(repo: string): Promise<number | null> {
  const cached = stars.get(repo)

  if (cached !== undefined) return cached
  const { text } = await ask(`https://api.github.com/repos/${repo}`, 256 * 1024, {
    accept: 'application/vnd.github+json',
  })
  const count = starsIn(text)

  // A failure is kept for an hour only, so a rate limit does not hide stars all day.
  if (count === null) stars.set(repo, null, Date.now() - DAY + SEARCH_TTL)
  else stars.set(repo, count)

  return count
}
