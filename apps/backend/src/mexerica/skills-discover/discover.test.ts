import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import { discoverSkills } from './catalog'
import { frontmatterDescription, parseHits } from './client'
import { createSkillsDiscoverRoutes, skillsDiscoverCapabilities } from './routes'

import type { DiscoverDeps } from './catalog'

const hit = (source: string, skillId: string, installs: number) => ({
  id: `${source}/${skillId}`,
  source,
  skillId,
  name: skillId,
  installs,
})

describe('parseHits', () => {
  test('keeps only skills from a GitHub repository, with safe names', () => {
    const hits = parseHits({
      skills: [
        { source: 'acme/skills', skillId: 'pdf', name: 'pdf', installs: 12 },
        { source: 'open.feishu.cn', skillId: 'lark-doc', installs: 9 },
        { source: 'acme/skills', skillId: '../etc', installs: 1 },
        { source: 'acme/skills', skillId: 'x', installs: -3 },
      ],
    })

    expect(hits.map((h) => h.id)).toEqual(['acme/skills/pdf', 'acme/skills/x'])
    expect(hits[1]?.installs).toBe(0)
  })

  test('an unreadable answer reads as no skills', () => {
    expect(parseHits(null)).toEqual([])
    expect(parseHits({ skills: 'no' })).toEqual([])
  })
})

describe('frontmatterDescription', () => {
  test('reads the description and caps its length', () => {
    expect(frontmatterDescription('---\nname: a\ndescription: "Does PDFs"\n---\nbody')).toBe(
      'Does PDFs',
    )
    expect(frontmatterDescription(`---\ndescription: ${'x'.repeat(500)}\n---\n`)?.length).toBe(300)
    expect(frontmatterDescription('# no frontmatter')).toBeNull()
  })
})

describe('discoverSkills', () => {
  const deps = (hits: ReturnType<typeof hit>[] | null): DiscoverDeps & { queries: string[] } => {
    const queries: string[] = []

    return {
      queries,
      search: async (query) => {
        queries.push(query)

        return hits
      },
      describe: async (h) => `about ${h.skillId}`,
      stars: async (repo) => (repo === 'acme/skills' ? 42 : null),
    }
  }

  test('a category is a search we chose, sorted by installs', async () => {
    const d = deps([hit('acme/skills', 'a', 5), hit('other/repo', 'b', 50)])
    const skills = await discoverSkills({ query: '', category: 'design' }, d)

    expect(d.queries).toEqual(['design'])
    expect(skills?.map((s) => s.skillId)).toEqual(['b', 'a'])
    expect(skills?.[1]).toMatchObject({ stars: 42, description: 'about a', repo: 'acme/skills' })
  })

  test('a typed search keeps skills.sh order and wins over the category', async () => {
    const d = deps([hit('acme/skills', 'a', 5), hit('other/repo', 'b', 50)])
    const skills = await discoverSkills({ query: ' pdf ', category: 'design' }, d)

    expect(d.queries).toEqual(['pdf'])
    expect(skills?.map((s) => s.skillId)).toEqual(['a', 'b'])
  })

  test('skills.sh not answering is reported, not shown as empty', async () => {
    expect(await discoverSkills({ query: '', category: 'popular' }, deps(null))).toBeNull()
  })
})

describe('discover routes', () => {
  test('announce Discover only when on', () => {
    expect(skillsDiscoverCapabilities(false)).toEqual({})
    expect(skillsDiscoverCapabilities(true)).toMatchObject({ skillsDiscover: 1 })
  })

  test('answer 404 when off', async () => {
    const app = createSkillsDiscoverRoutes(() => false)

    app.onError(errorHandler)
    expect((await app.request('/search?q=pdf')).status).toBe(404)
  })

  test('a catalog that did not answer is a 503, and a bad category a 400', async () => {
    const app = createSkillsDiscoverRoutes(() => true, {
      discover: async () => null,
      preview: async () => {
        throw new Error('not called')
      },
    })

    app.onError(errorHandler)
    expect((await app.request('/search?q=pdf')).status).toBe(503)
    expect((await app.request('/search?category=nope')).status).toBe(400)
  })

  test('a viewer may search the catalog but not download a preview into the team', async () => {
    const TEAM = 'aaaaaaaaaaaaaaaaaaaaaaaa'
    const USER = 'bbbbbbbbbbbbbbbbbbbbbbbb'
    const scopes: string[] = []
    const server = (role: string) => {
      const app = new Hono()

      app.use('*', async (c, next) => {
        c.set('teamId' as never, TEAM)
        c.set('userId' as never, USER)
        c.set('teamRole' as never, role)
        await next()
      })
      app.route(
        '/d',
        createSkillsDiscoverRoutes(() => true, {
          discover: async () => [],
          preview: async (scope) => {
            scopes.push(scope)

            return {} as never
          },
        }),
      )
      app.onError(errorHandler)

      return app
    }
    const post = (app: Hono, query = '') =>
      app.request(`/d/preview${query}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: 'acme/skills/pdf' }),
      })

    expect((await server('VIEWER').request('/d/search?q=pdf')).status).toBe(200)
    expect((await post(server('VIEWER'))).status).toBe(403)
    expect((await post(server('EDITOR'))).status).toBe(200)
    expect((await post(server('VIEWER'), '?scope=personal')).status).toBe(200)
    expect(scopes).toEqual([`teams/${TEAM}`, `teams/${TEAM}/users/${USER}`])
  })
})
