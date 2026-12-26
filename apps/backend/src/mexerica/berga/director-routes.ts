// The Director mode's routes, inside Berga's (same sign-in and private scope rules).
import { Hono } from 'hono'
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
import { managedDirector } from './director-cloud'
import { withDirectorProgress } from './director-progress'
import { stillVisible } from './director-gate'
import { ensureDirector, listDirectorLog } from './director-store'

import type { Context } from 'hono'

/** Berga's routes run after sign-in, which sets who and which team. */
type Env = { Variables: { userId: string; teamId: string } }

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
const lesson = zv('param', z.object({ id: z.guid() }))

// A line about a task the person can no longer open keeps its verdict, never its title.
const logView = (
  entry: Awaited<ReturnType<typeof listDirectorLog>>[number],
  visible: Set<string>,
) => ({
  id: entry._id,
  at: entry.at.toISOString(),
  kind: entry.kind,
  via: entry.via,
  ...(entry.outcome ? { outcome: entry.outcome } : {}),
  looked: entry.looked,
  classificationCalls: entry.classificationCalls,
  decisionChecks: entry.decisionChecks,
  tokens: entry.tokens,
  items: entry.items.map((item) =>
    visible.has(item.sessionId) ? item : { verdict: item.verdict, reason: item.reason },
  ),
  ...(entry.note &&
  !(
    entry.kind === 'settings' &&
    managedDirector() &&
    /^(?:models|decisionModel|decisionConnection):/mu.test(entry.note)
  )
    ? { note: entry.note }
    : {}),
})

export function createDirectorRoutes() {
  const app = new Hono<Env>()
  const scope = (c: Context<Env>) =>
    normalizeAutopilotScope({ userId: c.get('userId'), teamId: c.get('teamId') })

  if (!config.mexericaBergaAutopilot.directorEnabled) return app
  // The Director is on by default: opening the brief or the tower enrolls the person.
  for (const path of ['/brief', '/tower']) {
    app.use(path, async (c, next) => {
      if (c.req.method === 'GET') {
        await ensureDirector(scope(c), new Date()).catch((error: unknown) => {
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
  app.get('/director/log', async (c) => {
    const entries = await listDirectorLog(scope(c))
    const visible = await stillVisible(
      scope(c),
      entries.flatMap((entry) => entry.items.map((item) => item.sessionId)),
    )

    const progress = await withDirectorProgress(scope(c), entries, visible)

    return c.json({ entries: progress.map((entry) => logView(entry, visible)) })
  })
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

  return app
}

export const directorCapabilities = () =>
  config.mexericaBergaAutopilot.directorEnabled ? { director: 1, directorLessons: 1 } : {}
