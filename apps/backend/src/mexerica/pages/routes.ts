import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'

import { json, parsed, personOnly, unavailable } from '../bot-storage/http'

import { callPages } from './gateway'

import type { MexericaPagesSettings } from '@/config/mexerica-pages'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

type Env = { Variables: AuthVariables }

const pageId = z.uuid()
const version = z.number().int().positive()
const offset = z.coerce.number().int().min(0).max(100_000).default(0)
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
  const app = new Hono<Env>()
  const ready = (c: Context<Env>) => {
    const current = settings()

    if (!current) return unavailable()
    personOnly(c)
    c.header('Cache-Control', 'private, no-store')

    return { current, owner: c.get('userId') }
  }

  app.get('/mexerica-pages', async (c) => {
    const { current, owner } = ready(c)

    return c.json(
      await callPages(current, 'list', owner, { offset: parsed(offset, c.req.query('offset')) }),
    )
  })

  // A code that opens the private page once, for a minute.
  app.post('/mexerica-pages/:id/open', async (c) => {
    const { current, owner } = ready(c)

    return c.json({
      ticket: await callPages(current, 'open', owner, { id: parsed(pageId, c.req.param('id')) }),
    })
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
