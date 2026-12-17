// The Director mode's routes, inside Berga's (same sign-in and private scope rules).
import { z } from 'zod'

import { config } from '@/config'
import { logError } from '@/lib/observability'
import { zv } from '@/lib/validate'

import { normalizeAutopilotScope } from './autopilot-settings-policy'
import {
  readDirectorView,
  resetDirector,
  updateDirectorSettings,
  wakeDirectorNow,
} from './director'
import {
  editDirectorLesson,
  listDirectorLessons,
  removeDirectorLesson,
  teachDirectorLesson,
} from './director-lessons'
import { ensureDirector, listDirectorLog } from './director-store'

import type { Scope } from './proposal-store'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { Context, Hono } from 'hono'

type Env = { Variables: TeamAuthVariables }

const record = z.record(z.string(), z.unknown())
const wake = z
  .object({
    kind: z.enum(['now', 'sweep']),
    locale: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,35}$/u)
      .optional(),
  })
  .strict()
const lesson = zv('param', z.object({ id: z.string().uuid() }))

const logView = (entry: Awaited<ReturnType<typeof listDirectorLog>>[number]) => ({
  id: entry._id,
  at: entry.at.toISOString(),
  kind: entry.kind,
  via: entry.via,
  ...(entry.outcome ? { outcome: entry.outcome } : {}),
  looked: entry.looked,
  items: entry.items,
  ...(entry.note ? { note: entry.note } : {}),
})

export function registerDirectorRoutes(app: Hono<Env>, scope: (c: Context<Env>) => Scope) {
  if (!config.mexericaBergaAutopilot.directorEnabled) return
  // The Director is on by default: opening the brief or the tower enrolls the person.
  for (const path of ['/brief', '/tower']) {
    app.use(path, async (c, next) => {
      if (c.req.method === 'GET') {
        const member = normalizeAutopilotScope({ userId: c.get('userId'), teamId: c.get('teamId') })

        await ensureDirector(member, new Date()).catch((error: unknown) => {
          logError('mexerica.berga.director_enroll_failed', error)
        })
      }
      await next()
    })
  }
  app.get('/director', async (c) => c.json(await readDirectorView(scope(c))))
  app.put('/director/settings', zv('json', record), async (c) =>
    c.json(await updateDirectorSettings(scope(c), c.req.valid('json'))),
  )
  app.post('/director/wake', zv('json', wake), async (c) =>
    c.json(await wakeDirectorNow(scope(c), { sweep: c.req.valid('json').kind === 'sweep' })),
  )
  app.post('/director/reset', zv('json', z.object({}).strict()), async (c) =>
    c.json(await resetDirector(scope(c))),
  )
  app.get('/director/log', async (c) =>
    c.json({ entries: (await listDirectorLog(scope(c))).map(logView) }),
  )
  app.get('/director/lessons', async (c) => c.json(await listDirectorLessons(scope(c))))
  app.post('/director/lessons', zv('json', record), async (c) =>
    c.json(await teachDirectorLesson(scope(c), c.req.valid('json'), 'window')),
  )
  app.put('/director/lessons/:id', lesson, zv('json', record), async (c) =>
    c.json(
      await editDirectorLesson(scope(c), c.req.valid('param').id, c.req.valid('json'), 'window'),
    ),
  )
  app.delete('/director/lessons/:id', lesson, async (c) =>
    c.json(await removeDirectorLesson(scope(c), c.req.valid('param').id, 'window')),
  )
}

export const directorCapabilities = () =>
  config.mexericaBergaAutopilot.directorEnabled ? { director: 1, directorLessons: 1 } : {}
