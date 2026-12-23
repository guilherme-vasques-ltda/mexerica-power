import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'

import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { summaryOnSharedComputer } from '../meeting-summary/shared-computer'
import { summarizeMeeting } from '../meeting-summary/summarize'

import { meetingWords, noteId, notFound, operation, search } from './model'
import { createPersonalNotesService } from './store'

import type { Owner } from './store'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

type Env = { Variables: TeamAuthVariables & { personalNotesOwner: Owner } }
type Deps = {
  enabled: (owner: Owner) => boolean
  server: string
  service: ReturnType<typeof createPersonalNotesService>
  summarize?: typeof summarizeMeeting
  onSharedComputer?: typeof summaryOnSharedComputer
}

async function body(c: { req: { json: () => Promise<unknown> } }) {
  return c.req.json().catch(() => null)
}

export function createPersonalNotesRoutes(
  deps: Deps = {
    enabled: ({ teamId, userId }) =>
      Boolean(config.auth.jwtSecret) &&
      config.mexericaPersonalNotes.enabled &&
      (config.mexericaPersonalNotes.pilot.size === 0 ||
        config.mexericaPersonalNotes.pilot.has(`${teamId}:${userId}`)),
    server: config.auth.publicBaseUrl,
    service: createPersonalNotesService(config.auth.jwtSecret ?? ''),
  },
) {
  const app = new Hono<Env>()

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    const userId = c.get('userId')

    if (
      !userId ||
      !c.get('sessionId') ||
      c.get('agentRun') ||
      c.get('cliToken') ||
      c.get('previewConversationOwnerUserId') ||
      c.get('previewCredentialLimit') ||
      c.req.header('X-Mexerica-Expected-User') !== userId
    )
      return notFound()
    const owner = { teamId: c.get('team').id, userId, server: deps.server }

    if (!deps.enabled(owner)) return notFound()
    if (new URL(c.req.url).search)
      throw new AppError(400, 'invalid_request', 'Unexpected notes query parameters.')
    c.set('personalNotesOwner', owner)
    await next()
  })

  app.get('/capability', (c) =>
    c.json({
      personalNotes: true,
      version: 1,
      noteExtras: 1,
      meetingSummary: 1,
      teamName: c.get('team').name,
    }),
  )
  app.get('/notes', async (c) =>
    c.json({ notes: await deps.service.list(c.get('personalNotesOwner')) }),
  )
  app.get('/notes/:id', async (c) => {
    const id = noteId.safeParse(c.req.param('id'))

    if (!id.success) return notFound()

    return c.json(await deps.service.read(c.get('personalNotesOwner'), id.data))
  })
  app.post('/search', bodyLimit({ maxSize: 2_048 }), async (c) => {
    const parsed = search.safeParse(await body(c))

    if (!parsed.success) throw new AppError(400, 'invalid_request', 'Invalid notes search.')

    return c.json({
      notes: await deps.service.search(c.get('personalNotesOwner'), parsed.data.query),
    })
  })
  app.post('/apply', bodyLimit({ maxSize: 512_000 }), async (c) => {
    const parsed = operation.safeParse(await body(c))

    if (!parsed.success) throw new AppError(400, 'invalid_request', 'Invalid notes operation.')

    return c.json(await deps.service.apply(c.get('personalNotesOwner'), parsed.data))
  })
  app.get('/meeting-summary', async (c) => {
    const { teamId, userId } = c.get('personalNotesOwner')
    const onSharedComputer = deps.onSharedComputer ?? summaryOnSharedComputer

    return c.json({ sharedComputer: await onSharedComputer({ teamId, userId }) })
  })
  app.post('/meeting-summary', bodyLimit({ maxSize: 512_000 }), async (c) => {
    const parsed = meetingWords.safeParse(await body(c))

    if (!parsed.success) throw new AppError(400, 'invalid_request', 'Invalid meeting transcript.')
    const { teamId, userId } = c.get('personalNotesOwner')
    const summarize = deps.summarize ?? summarizeMeeting

    return c.json({ summary: await summarize({ teamId, userId }, parsed.data) })
  })

  return app
}
