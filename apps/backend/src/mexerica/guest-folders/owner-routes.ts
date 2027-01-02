import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { fromSignedInApp } from '@/mexerica/owner-typed'

import {
  inviteGuestSchema,
  MAX_FORM_BYTES,
  MAX_VERSION_BYTES,
  publishVersionSchema,
  updateGuestSchema,
} from './contract'
import { invite, missing, publish, readFolder, revoke, updateGuest } from './owner'

import type {
  GuestFolderCapabilities,
  InviteGuestResponse,
  PublishVersionResponse,
  RevokeGuestResponse,
  UpdateGuestResponse,
} from './contract'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Context, MiddlewareHandler } from 'hono'

type Env = { Variables: TeamAuthVariables }

const sessionId = z.string().min(1).max(256)
const folderParams = zv('param', z.object({ sessionId }))
const guestParams = zv('param', z.object({ sessionId, guestId: z.uuid() }))

function scope(c: Context<Env>, session: string) {
  return { teamId: c.get('teamId'), ownerId: c.get('userId'), sessionId: session }
}

const limit = (maxSize: number) =>
  bodyLimit({
    maxSize,
    onError: () => {
      throw new AppError(413, 'payload_too_large', 'Request body is too large')
    },
  })

async function service<T>(call: () => Promise<T>) {
  try {
    return await call()
  } catch (error) {
    if (error instanceof AppError) throw error
    // Database errors may name fields or values. Keep them out of responses and telemetry.
    throw new AppError(503, 'internal_error', 'Please try again')
  }
}

export function createGuestFolderOwnerRoutes(editor: MiddlewareHandler<Env>) {
  const app = new Hono<Env>()

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    if (!config.mexericaGuestFolders) throw missing()
    if (!fromSignedInApp(c)) throw new AppError(403, 'forbidden', 'Forbidden')
    await next()
  })
  app.get('/capabilities', (c) => c.json<GuestFolderCapabilities>({ guestFolders: 1 }))
  app.get('/:sessionId', folderParams, async (c) =>
    c.json(await service(() => readFolder(scope(c, c.req.valid('param').sessionId)))),
  )
  app.put(
    '/:sessionId/version',
    editor,
    folderParams,
    limit(MAX_VERSION_BYTES),
    zv('json', publishVersionSchema),
    async (c) =>
      c.json<PublishVersionResponse>(
        await service(() =>
          publish(scope(c, c.req.valid('param').sessionId), c.req.valid('json').files),
        ),
      ),
  )
  app.post(
    '/:sessionId/guests',
    editor,
    folderParams,
    limit(MAX_FORM_BYTES),
    zv('json', inviteGuestSchema),
    async (c) =>
      c.json<InviteGuestResponse>(
        await service(() => invite(scope(c, c.req.valid('param').sessionId), c.req.valid('json'))),
        201,
      ),
  )
  app.patch(
    '/:sessionId/guests/:guestId',
    editor,
    guestParams,
    limit(MAX_FORM_BYTES),
    zv('json', updateGuestSchema),
    async (c) => {
      const { sessionId: session, guestId } = c.req.valid('param')

      return c.json<UpdateGuestResponse>(
        await service(() => updateGuest(scope(c, session), guestId, c.req.valid('json'))),
      )
    },
  )
  app.delete('/:sessionId/guests/:guestId', guestParams, async (c) => {
    const { sessionId: session, guestId } = c.req.valid('param')

    return c.json<RevokeGuestResponse>(await service(() => revoke(scope(c, session), guestId)))
  })

  return app
}
