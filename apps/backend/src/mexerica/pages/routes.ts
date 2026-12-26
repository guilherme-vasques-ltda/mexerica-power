import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'

import { config } from '@/config'

import { botAccess } from '../bot-storage/access'
import { json, parsed, personOnly, unavailable } from '../bot-storage/http'

import { callPages, pageUrl } from './gateway'
import { openerUrl } from './opener'
import { prototypeOf, publicationOf, publish } from './publish'

import type { AuthedEnv } from '../bot-storage/access'
import type { MexericaPagesSettings } from '@/config/mexerica-pages'
import type { Context } from 'hono'

const pageId = z.uuid()
const version = z.number().int().positive()
const offset = z.coerce.number().int().min(0).max(100_000).default(0)
const slug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/u)
const artifactId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/u)
/** What the pages service takes, in characters; escaped as JSON each may weigh six bytes. */
const MAX_HTML = 2_000_000
const publication = z
  .object({
    version,
    html: z.string().min(1).max(MAX_HTML),
    requestId: z.uuid(),
    replaces: z.object({ id: pageId, version }).strict().optional(),
  })
  .strict()
const change = z.union([
  z.object({ version, title: z.string().trim().min(1).max(120) }).strict(),
  z.object({ version, visibility: z.enum(['private', 'link']) }).strict(),
])

/**
 * The pages a person published, for that person alone, signed in to the app: an agent's token is
 * refused, since what is on the web changes only with the person's confirmation. The owner is
 * always who signed in, never something the app sends.
 */
export function createPagesRoutes(
  settings: () => MexericaPagesSettings = () => config.mexericaPages,
) {
  const app = new Hono<AuthedEnv>()
  const ready = (c: Context<AuthedEnv>) => {
    const current = settings()

    if (!current) return unavailable()
    personOnly(c)
    c.header('Cache-Control', 'private, no-store')

    return { current, owner: c.get('userId') }
  }

  app.get('/mexerica-pages', async (c) => {
    const { current, owner } = ready(c)

    const { stats, pages } = await callPages(current, 'list', owner, {
      offset: parsed(offset, c.req.query('offset')),
    })

    return c.json({ stats, pages: pages.map((page) => ({ ...page, url: pageUrl(page.slug) })) })
  })

  // A link that opens the private page once, within a minute.
  app.post('/mexerica-pages/:id/open', async (c) => {
    const { current, owner } = ready(c)
    const id = parsed(pageId, c.req.param('id'))
    const page = parsed(z.object({ slug }).strict(), await json(c))

    return c.json({ url: openerUrl(page.slug, await callPages(current, 'open', owner, { id })) })
  })

  const ofPrototype = '/mexerica-pages/bots/:sessionId/prototypes/:id'
  const lineFor = async (c: Context<AuthedEnv>) =>
    prototypeOf((await botAccess(c)).space, parsed(artifactId, c.req.param('id')))

  app.get(ofPrototype, async (c) => {
    const { current, owner } = ready(c)

    return c.json(await publicationOf(current, owner, await lineFor(c)))
  })

  app.post(ofPrototype, bodyLimit({ maxSize: 6 * MAX_HTML + 4096 }), async (c) => {
    const { current, owner } = ready(c)
    const line = await lineFor(c)

    return c.json(await publish(current, owner, line, parsed(publication, await json(c))), 201)
  })

  app.patch('/mexerica-pages/:id', async (c) => {
    const { current, owner } = ready(c)
    const id = parsed(pageId, c.req.param('id'))
    const body = parsed(change, await json(c))
    const [action, value] =
      'title' in body ? ['title', body.title] : ['visibility', body.visibility]

    return c.json(
      await callPages(current, 'change', owner, { id, version: body.version, action, value }),
    )
  })

  app.delete('/mexerica-pages/:id', async (c) => {
    const { current, owner } = ready(c)
    const id = parsed(pageId, c.req.param('id'))
    const at = parsed(z.coerce.number().pipe(version), c.req.query('version'))

    return c.json(await callPages(current, 'change', owner, { id, version: at, action: 'delete' }))
  })

  return app
}
