// The person's own switches and undo. Mounted inside Berga's routes, after their sign-in checks:
// no agent, token or tool reaches them.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { assertMember } from '../berga/dispatch-reads'

import { ALONE_KINDS } from './kinds'
import { findAction, readAloneSettings, saveAloneSettings } from './store'
import { undoAction } from './undo'

const action = zv('param', z.object({ id: z.string().uuid() }))
const change = z.union([
  z.object({ off: z.boolean() }).strict(),
  z.object({ kind: z.enum(ALONE_KINDS), ask: z.boolean() }).strict(),
])

export function createAloneRoutes() {
  const app = new Hono<{ Variables: { userId: string; teamId: string } }>()
  const member = async (c: { get: (key: 'userId' | 'teamId') => string }) => {
    const scope = { userId: c.get('userId'), teamId: c.get('teamId') }

    await assertMember(scope)

    return scope
  }

  app.get('/alone', async (c) => c.json(await readAloneSettings(await member(c))))
  app.put('/alone', zv('json', change), async (c) =>
    c.json(await saveAloneSettings(await member(c), c.req.valid('json'))),
  )
  app.get('/actions/:id', action, async (c) => {
    const found = await findAction(await member(c), c.req.valid('param').id)

    if (!found) throw new AppError(404, 'berga_action_missing', 'This action is no longer kept.')

    return c.json({ state: found.state })
  })
  app.post('/actions/:id/undo', action, zv('json', z.object({}).strict()), async (c) =>
    c.json(await undoAction(await member(c), c.req.valid('param').id)),
  )

  return app
}
