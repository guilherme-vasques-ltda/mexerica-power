// The Discover grid: a search on skills.sh, or a category (a search we chose),
// with each skill's description and its repository's stars added.
import { mapPool } from '@/lib/concurrency'

import { repoStars, searchSkillsSh, skillDescription } from './client'

import type { SkillsShHit } from './client'

/** Categories are ours: skills.sh has none, so each one is a search. */
export const DISCOVER_CATEGORIES = {
  popular: 'skills',
  engineering: 'code review',
  design: 'design',
  documents: 'pdf',
  research: 'research',
  browser: 'browser',
  video: 'video',
  marketing: 'marketing',
  data: 'data analysis',
} as const

export type DiscoverCategory = keyof typeof DISCOVER_CATEGORIES

export type DiscoverSkill = {
  id: string
  name: string
  skillId: string
  repo: string
  installs: number
  stars: number | null
  description: string | null
  url: string
}

export type DiscoverDeps = {
  search: typeof searchSkillsSh
  describe: typeof skillDescription
  stars: typeof repoStars
}

const defaultDeps: DiscoverDeps = {
  search: searchSkillsSh,
  describe: skillDescription,
  stars: repoStars,
}

export const DISCOVER_PAGE = 24

/** Null when skills.sh did not answer. */
export async function discoverSkills(
  input: { query: string; category: DiscoverCategory },
  deps: DiscoverDeps = defaultDeps,
): Promise<DiscoverSkill[] | null> {
  const query = input.query.trim() || DISCOVER_CATEGORIES[input.category]
  const hits = await deps.search(query, 60)

  if (!hits) return null
  const unique = [...new Map(hits.map((hit) => [hit.id, hit])).values()]
  const top = (
    input.query.trim() ? unique : [...unique].sort((a, b) => b.installs - a.installs)
  ).slice(0, DISCOVER_PAGE)
  const described = new Map<string, string | null>()
  const starred = new Map<string, number | null>()

  // Two hosts, each with its own limit of requests at a time.
  await Promise.all([
    mapPool(top, 8, async (hit: SkillsShHit) => {
      described.set(hit.id, await deps.describe(hit))
    }),
    mapPool([...new Set(top.map((hit) => hit.source))], 4, async (repo: string) => {
      starred.set(repo, await deps.stars(repo))
    }),
  ])

  return top.map((hit) => ({
    id: hit.id,
    name: hit.name,
    skillId: hit.skillId,
    repo: hit.source,
    installs: hit.installs,
    stars: starred.get(hit.source) ?? null,
    description: described.get(hit.id) ?? null,
    url: `https://skills.sh/${hit.id}`,
  }))
}
