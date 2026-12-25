import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { findSecrets } from '@/lib/secrets/scan'
import { zv } from '@/lib/validate'

import {
  NOTICE_MAX_CHARS,
  NOTICE_MAX_DAYS,
  publishTeamNotice,
  readTeamNotice,
  removeTeamNotice,
} from './store'

import type { TeamNotice } from './store'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { MiddlewareHandler } from 'hono'

const DAY_MS = 86_400_000
/** At least one character a person can see. */
const VISIBLE = /[^\p{C}\p{Z}\p{Default_Ignorable_Code_Point}\u2800]/u
const published = z
  .object({
    text: z
      .string()
      .transform((text) => text.replace(/\s+/gu, ' ').trim())
      .pipe(z.string().regex(VISIBLE).max(NOTICE_MAX_CHARS)),
    until: z.string().datetime({ offset: true }),
    seen: z.string().uuid().nullable(),
  })
  .strict()
const removed = z.object({ seen: z.string().uuid() }).strict()

const changed = () =>
  new AppError(409, 'team_notice_changed', 'Another administrator changed the notice.')
const answer = (notice: TeamNotice | null) => ({
  version: 1 as const,
  maxChars: NOTICE_MAX_CHARS,
  notice,
})

/** Everyone in the team reads it; `administrator` runs for whoever writes. People only, never a Bot. */
export function createTeamNoticeRoutes(
  administrator: MiddlewareHandler<{ Variables: TeamAuthVariables }>,
) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    if (c.get('cliToken') || c.get('agentRun'))
      throw new AppError(403, 'forbidden', 'The team notice is for people signed in to the app.')
    await next()
  })
  app.get('/', async (c) => c.json(answer(await readTeamNotice(c.get('teamId')))))
  app.put('/', administrator, zv('json', published), async (c) => {
    const { text, until: day, seen } = c.req.valid('json')
    const until = new Date(day)
    const ahead = until.getTime() - Date.now()

    if (ahead <= 0 || ahead > (NOTICE_MAX_DAYS + 1) * DAY_MS)
      throw new AppError(422, 'team_notice_date', 'Choose an end date in the next 90 days.')
    // A link to a shared document has a long random part too, and is no secret.
    if ((await findSecrets(text)).some(({ kind }) => kind !== 'high-entropy'))
      throw new AppError(422, 'secret_not_allowed', 'This looks like a key or password.')
    const notice = await publishTeamNotice(c.get('teamId'), c.get('userId'), { text, until, seen })

    if (!notice) throw changed()

    return c.json(answer(notice))
  })
  app.delete('/', administrator, zv('query', removed), async (c) => {
    if (!(await removeTeamNotice(c.get('teamId'), c.req.valid('query').seen))) throw changed()

    return c.json(answer(null))
  })

  return app
}
