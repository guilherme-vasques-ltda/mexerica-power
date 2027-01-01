import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { userSessions } from '@/lib/identity/sessions'

import { documentHosts } from '../bot-storage/device'
import { ensureSpace } from '../bot-storage/files'
import { failed, json, personOnly } from '../bot-storage/http'
import { sharedFolder } from '../bot-storage/names'
import { registerSpaceRoutes } from '../bot-storage/space-routes'

import { actorFor, choices } from './access'
import { registerDriveBrowser } from './browser'
import { listFor, recoveryFor, searchFor } from './catalog'
import { confirmMoveFor, moveFor } from './move'
import { registerReviews } from './reviews'
import { registerPublicLinks } from './public-links'
import { registerWikiSuggestions } from './wiki-suggestion-routes'
import { changeFor, createFor, readFor, withdrawPublication } from './service'
import { registerSourceWatches } from './source-watch/routes'

import type { Coverage } from './wiki-search'
import type { BotStorageContext } from '../bot-storage/files'
import type { AuthVariables } from '@/middleware/auth'
import type { Context, Hono } from 'hono'

type Env = { Variables: AuthVariables }

export function registerDrive(
  app: Hono<Env>,
  ready: () => BotStorageContext,
  requireShared: () => void,
  linksOn: () => void,
  reviewsOn: () => void,
  suggestionsOn: () => void,
) {
  const base = '/teams/:teamId/drive'
  const authorize = (c: Context<Env>) => {
    personOnly(c)
    c.header('Cache-Control', 'private, no-store')

    return actorFor(c.req.param('teamId') ?? '', c.get('userId'))
  }
  const enter = async (c: Context<Env>) => {
    const ctx = ready()
    const actor = await authorize(c)

    return { ctx, actor }
  }

  registerWikiSuggestions(app, base, (c) => {
    suggestionsOn()

    return enter(c)
  })
  registerSourceWatches(app, base, enter)
  registerReviews(app, base, (c) => {
    reviewsOn()

    return enter(c)
  })
  registerDriveBrowser(app, base, async (c) => {
    requireShared()
    const [actor, session] = await Promise.all([
      authorize(c),
      userSessions().findOne(
        {
          _id: new ObjectId(c.get('sessionId')),
          userId: c.get('userId'),
          expiresAt: { $gt: new Date() },
        },
        { projection: { _id: 1, expiresAt: 1 } },
      ),
    ])

    if (!session || session.expiresAt.getTime() <= Date.now())
      throw new AppError(401, 'unauthorized', 'Sign in again')
    requireShared()

    return actor
  })

  const personal = async (c: Context<Env>) => {
    const {
      actor: { teamId, userId },
    } = await enter(c)
    const space = await ensureSpace({ teamId, kind: 'personal', ref: userId, payerUserId: userId })

    return { userId, space, write: true, purge: true, folder: sharedFolder, top: '' }
  }

  registerSpaceRoutes(app, '/teams/:teamId/personal', personal, ready)
  registerPublicLinks(app, '/teams/:teamId/personal', personal, linksOn)
  app.get(`${base}/choices`, async (c) => {
    const { actor } = await enter(c)

    return c.json(await choices(actor))
  })
  app.get(`${base}/hosts`, async (c) => {
    const { actor } = await enter(c)

    return c.json({ hosts: await documentHosts(actor.userId) })
  })
  app.get(`${base}/documents`, async (c) => {
    const { ctx, actor } = await enter(c)

    const query = c.req.query('q') ?? ''

    if (query.length > 256) throw new AppError(400, 'invalid_request', 'Query too long')

    const wiki = c.req.query('wiki') === 'true'
    const coverage: Coverage = { unread: 0 }
    const items = await listFor(ctx, actor, wiki, query, coverage)

    return c.json(
      wiki && config.wikiReferences && c.req.query('coverage') === 'true'
        ? { items, unread: coverage.unread }
        : items,
    )
  })
  app.get(`${base}/search`, async (c) => {
    const { ctx, actor } = await enter(c)
    const query = (c.req.query('q') ?? '').trim()

    if (query.length < 2 || query.length > 200)
      throw new AppError(400, 'invalid_request', 'Search with 2 to 200 characters')

    return c.json(await searchFor(ctx, actor, c.req.query('wiki') === 'true', query))
  })
  app.post(`${base}/documents`, async (c) => {
    const { ctx, actor } = await enter(c)

    return c.json(await createFor(ctx, actor, await json(c)).catch(failed), 201)
  })
  app.get(`${base}/documents/:id`, async (c) => {
    const { ctx, actor } = await enter(c)
    const v = c.req.query('version')

    if (v !== undefined && v !== 'wiki' && !/^[1-9]\d{0,8}$/u.test(v))
      throw new AppError(400, 'invalid_request', 'Invalid version')
    if (c.req.query('accessOnly') === 'true') {
      if (v !== undefined && v !== 'wiki')
        throw new AppError(400, 'invalid_request', 'Invalid version')

      return c.json(await recoveryFor(actor, c.req.param('id') ?? '', v === 'wiki'))
    }
    const view = v === undefined || v === 'wiki' ? v : Number(v)

    return c.json(await readFor(ctx, actor, c.req.param('id') ?? '', view).catch(failed))
  })
  app.post(`${base}/documents/:id/withdraw`, async (c) => {
    const { actor } = await enter(c)

    await withdrawPublication(actor, c.req.param('id') ?? '', await json(c))

    return c.json({ ok: true })
  })
  app.post(`${base}/documents/:id/move`, async (c) => {
    const { ctx, actor } = await enter(c)

    return c.json(await moveFor(ctx, actor, c.req.param('id') ?? '', await json(c)).catch(failed))
  })
  app.post(`${base}/documents/:id/move/confirm`, async (c) => {
    const { ctx, actor } = await enter(c)

    return c.json(
      await confirmMoveFor(ctx, actor, c.req.param('id') ?? '', await json(c)).catch(failed),
    )
  })
  app.patch(`${base}/documents/:id`, async (c) => {
    const { ctx, actor } = await enter(c)

    return c.json(await changeFor(ctx, actor, c.req.param('id') ?? '', await json(c)).catch(failed))
  })
}
