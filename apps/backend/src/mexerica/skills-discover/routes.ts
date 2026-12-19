// Discover, mounted at /teams/:teamId/mexerica-skills-discover. On unless
// MEXERICA_SKILLS_DISCOVER=false; announced on /capabilities, so an app asks
// before showing it and a server without it answers 404. Searching reads only
// public catalogs; the preview downloads, so it is gated like a write. The
// install is the plain GitHub one (/skills/github/install) at the previewed commit.
import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { requireRole, scopeOf } from '../skill-packs/scope-gates'

import { DISCOVER_CATEGORIES, discoverSkills } from './catalog'
import { previewDiscovered } from './preview'

import type { ScopeVariables as Variables } from '../skill-packs/scope-gates'
import type { DiscoverCategory } from './catalog'

export const skillsDiscoverEnabled = () => config.mexericaSkillsDiscover.enabled

/** What this server supports, the key present only when on: an old app reads nothing. */
export const skillsDiscoverCapabilities = (enabled: boolean) =>
  enabled ? { skillsDiscover: 1, categories: Object.keys(DISCOVER_CATEGORIES) } : {}

const searchSchema = z.object({
  q: z.string().trim().max(100).default(''),
  category: z
    .enum(Object.keys(DISCOVER_CATEGORIES) as [DiscoverCategory, ...DiscoverCategory[]])
    .default('popular'),
})
const previewSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}\/[A-Za-z0-9._-]{1,128}$/),
})

export function createSkillsDiscoverRoutes(
  enabled: () => boolean = skillsDiscoverEnabled,
  deps: { discover: typeof discoverSkills; preview: typeof previewDiscovered } = {
    discover: discoverSkills,
    preview: previewDiscovered,
  },
) {
  const app = new Hono<{ Variables: Variables }>()

  app.get('/capabilities', (c) => c.json(skillsDiscoverCapabilities(enabled())))

  app.use('*', async (c, next) => {
    if (!enabled())
      throw new AppError(
        404,
        'mexerica_skills_discover_disabled',
        'This server does not support this',
      )
    await next()
  })

  app.get('/search', zv('query', searchSchema), async (c) => {
    const { q, category } = c.req.valid('query')
    const skills = await deps.discover({ query: q, category })

    if (!skills) throw new AppError(503, 'catalog_unavailable', 'The skills catalog did not answer')

    return c.json({ skills })
  })

  app.post(
    '/preview',
    requireRole('ADMINISTRATOR', 'EDITOR'),
    zv('json', previewSchema),
    async (c) => c.json(await deps.preview(scopeOf(c), c.req.valid('json').id)),
  )

  return app
}
