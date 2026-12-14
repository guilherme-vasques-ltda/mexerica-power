// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'
import { z } from 'zod'

import { json, parsed, personOnly } from '@/mexerica/bot-storage/http'

import { humanGrant, targets } from './access'
import { change, create, inputSchema, search } from './store'
import { takeHome, takeHomeSchema } from './take-home'

import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

const root = '/notebooks/:teamId'
const notebook = `${root}/:sessionId` as const
const entry = `${notebook}/:id` as const
const version = z.number().int().positive().safe()
const query = z
  .object({
    query: z.string().max(256).optional(),
    state: z.enum(['active', 'expired', 'forgotten']).optional(),
  })
  .strict()
const deletion = z
  .object({
    version: z.string().regex(/^[1-9]\d*$/),
    purge: z.enum(['true', 'false']).optional(),
  })
  .strict()
const patch = z.union([
  inputSchema.extend({ version }),
  z
    .object({ version, action: z.literal('share'), audience: z.string().regex(/^[a-f0-9]{64}$/) })
    .strict(),
])

type Env = { Variables: AuthVariables }
function identity(c: Context<Env>) {
  personOnly(c)

  return {
    userId: c.get('userId'),
    teamId: parsed(z.string().regex(/^[0-9a-f]{24}$/), c.req.param('teamId')),
  }
}

function resolve(c: Context<Env>) {
  const person = identity(c)
  const sessionId = parsed(z.string().min(1).max(256), c.req.param('sessionId'))

  return () => humanGrant(person, sessionId)
}

export function createNotebookRoutes() {
  const app = new Hono<Env>()

  // `takeHome` tells clients this server copies channel posts into a Bot notebook.
  app.get(root, async (c) => c.json({ targets: await targets(identity(c)), takeHome: true }))
  app.post(`${root}/take-home`, async (c) => {
    const person = identity(c)

    return c.json({ item: await takeHome(person, parsed(takeHomeSchema, await json(c))) }, 201)
  })
  app.get(notebook, async (c) => {
    const access = resolve(c)
    const { query: text, state } = parsed(query, c.req.query())

    return c.json({ items: await search(access, text, state) })
  })
  app.post(notebook, async (c) => {
    const access = resolve(c)

    return c.json({ item: await create(access, parsed(inputSchema, await json(c))) }, 201)
  })
  app.patch(entry, async (c) => {
    const access = resolve(c)
    const { version, ...fields } = parsed(patch, await json(c))

    const action = 'action' in fields ? { audience: fields.audience } : fields

    return c.json(await change(access, c.req.param('id'), version, action))
  })
  app.delete(entry, async (c) => {
    const access = resolve(c)
    const { version: raw, purge } = parsed(deletion, c.req.query())

    return c.json(
      await change(
        access,
        c.req.param('id'),
        parsed(version, Number(raw)),
        purge === 'true' ? 'purge' : 'forget',
      ),
    )
  })

  return app
}
