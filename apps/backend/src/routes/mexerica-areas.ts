// The personal areas each signed-in person turned off (MEP-978). GET also tells a client the
// server keeps this choice; an older server answers 404 and the client keeps it on the device.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { hiddenAreasOf, MAX_AREAS, saveHiddenAreas } from '@/mexerica/area-preferences/store'
import { requireAuth } from '@/middleware/auth'

import type { AuthVariables } from '@/middleware/auth'

const body = z.object({ hidden: z.array(z.string().max(32)).max(MAX_AREAS) }).strict()

type Store = { read: typeof hiddenAreasOf; save: typeof saveHiddenAreas }

export function createAreaPreferenceRoutes(
  store: Store = { read: hiddenAreasOf, save: saveHiddenAreas },
) {
  const app = new Hono<{ Variables: AuthVariables }>()

  app.use('*', requireAuth)
  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    if (!c.get('sessionId') || c.get('agentRun') || c.get('cliToken'))
      throw new AppError(404, 'not_found', 'Not found')
    await next()
  })
  app.get('/', async (c) => c.json({ version: 1, hidden: await store.read(c.get('userId')) }))
  app.put('/', async (c) => {
    const parsed = body.safeParse(await c.req.json().catch(() => null))

    if (!parsed.success) throw new AppError(400, 'invalid_request', 'Invalid area preferences.')
    const hidden = await store.save(c.get('userId'), parsed.data.hidden)

    if (!hidden) throw new AppError(404, 'not_found', 'Not found')

    return c.json({ version: 1, hidden })
  })

  return app
}
