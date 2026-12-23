// The signed-in person's silence (MEP-1773). GET also tells a client the server keeps it; an older
// server answers 404 and the client hides the control.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { validTimeZone } from '@/mexerica/berga/brief-policy'
import { saveSilence, silencedUntilOf } from '@/mexerica/silence/store'
import { requireAuth } from '@/middleware/auth'

import { SILENCE_CHOICES } from '../../../../packages/notice-rule/src/notice-rule.ts'

import type { AuthVariables } from '@/middleware/auth'

const body = z
  .object({
    choice: z.enum([...SILENCE_CHOICES, 'off']),
    timeZone: z.string().min(1).max(64).refine(validTimeZone, 'Unknown time zone'),
  })
  .strict()

type Store = { read: typeof silencedUntilOf; save: typeof saveSilence }

export function createSilenceRoutes(store: Store = { read: silencedUntilOf, save: saveSilence }) {
  const app = new Hono<{ Variables: AuthVariables }>()

  app.use('*', requireAuth)
  // Only the person silences themselves: never a Bot's turn or a command-line token.
  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    if (!c.get('sessionId') || c.get('agentRun') || c.get('cliToken'))
      throw new AppError(404, 'not_found', 'Not found')
    await next()
  })
  app.get('/', async (c) =>
    c.json({ version: 1, silencedUntil: await store.read(c.get('userId')) }),
  )
  app.put('/', async (c) => {
    const parsed = body.safeParse(await c.req.json().catch(() => null))

    if (!parsed.success) throw new AppError(400, 'invalid_request', 'Invalid silence.')
    const saved = await store.save(c.get('userId'), parsed.data)

    if (!saved) throw new AppError(404, 'not_found', 'Not found')

    return c.json({ version: 1, ...saved })
  })

  return app
}
