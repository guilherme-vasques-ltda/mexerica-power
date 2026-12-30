// `/mexerica-fal`: the person's yes for a Bot to send its own requests on their saved fal.ai key
// (`/grants`) and to each batch of them (`/batches`), both from their signed-in app only; and the way
// those requests go (`/queue`, with a pass).
import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { requireSignedInPerson } from '@/mexerica/support-tickets/session'

import { approveFalBatch, falBatchView, refuseFalBatch, showFalRequest } from './batch'
import { passKey, readFalPass, relayFollow, relaySubmit } from './relay'

import type { FalBatchRefusal } from './batch'
import type { FalFollow } from './fal'
import type { FalRelayDeps } from './relay'
import type { FalPass } from './relay-store'
import type { ImageChoiceStore } from './types'
import type { AuthedEnv } from '@/mexerica/bot-storage/access'
import type { StorageBot } from '@/mexerica/bot-storage/bots'
import type { Context, MiddlewareHandler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'

export type FalRelayRouteDeps = FalRelayDeps & {
  choices: ImageChoiceStore
  bot: (sessionId: string, teamId: string) => Promise<StorageBot | null>
}

type PassEnv = { Variables: { pass: FalPass } }

const grantBody = z.object({ allowed: z.boolean() }).strict()
const approveBody = z.object({ digest: z.string().regex(/^[0-9a-f]{64}$/u) }).strict()
const PASS = /^Key ([\w-]{43})$/u

const notFound = (message: string) => new AppError(404, 'not_found', message)

const whileOn =
  (deps: FalRelayRouteDeps): MiddlewareHandler =>
  async (_c, next) => {
    if (!deps.settings().enabled) throw notFound('Images are not available')
    await next()
  }

function grants(deps: FalRelayRouteDeps, signedIn: MiddlewareHandler<AuthedEnv>) {
  const app = new Hono<AuthedEnv>()
  /** The caller's own Bot, by its conversation; anything else answers as if it did not exist. */
  const mine = async (c: Context<AuthedEnv>) => {
    const bot = await deps.bot(c.req.param('sessionId') ?? '', c.req.param('teamId') ?? '')

    if (bot?.userId !== c.get('userId') || !(await deps.owned(bot))) throw notFound('Bot not found')

    return bot
  }
  const view = async (bot: StorageBot) => ({
    botId: bot.sessionId,
    allowed: (await deps.choices.bots(bot.userId)).includes(bot.sessionId),
    key: (await deps.keys.get(bot.userId, 'fal'))?.status === 'ok',
    perDay: deps.requestsPerDay(),
  })

  app.use('*', signedIn, requireSignedInPerson, whileOn(deps))
  app.get('/', async (c) =>
    c.json({ bots: await deps.choices.bots(c.get('userId')), perDay: deps.requestsPerDay() }),
  )
  app.get('/:teamId/:sessionId', async (c) => c.json(await view(await mine(c))))
  app.put('/:teamId/:sessionId', async (c) => {
    const body = grantBody.safeParse(await c.req.json().catch(() => null))

    if (!body.success) throw new AppError(422, 'invalid_input', 'Invalid request')
    const bot = await mine(c)

    if (body.data.allowed && (await deps.deletionPending(bot.userId)))
      throw new AppError(409, 'account_deletion_pending', 'This account is being deleted')
    await deps.choices.allowBot(bot.userId, bot.sessionId, body.data.allowed)

    return c.json(await view(bot))
  })

  return app
}

const REFUSED: Record<FalBatchRefusal, [ContentfulStatusCode, string, string]> = {
  image_not_allowed: [403, 'fal_not_allowed', 'This Agent may no longer use the fal.ai key'],
  image_key_missing: [409, 'fal_key_missing', 'There is no working fal.ai key in Settings'],
  fal_daily_limit: [429, 'fal_daily_limit', 'This Agent reached its fal.ai requests for today'],
  fal_batch_changed: [409, 'fal_batch_changed', 'This batch changed; look at it again'],
  fal_batch_expired: [410, 'fal_batch_expired', 'This card expired: nothing was sent'],
}

function batches(deps: FalRelayRouteDeps, signedIn: MiddlewareHandler<AuthedEnv>) {
  const app = new Hono<AuthedEnv>()
  const mine = async (c: Context<AuthedEnv>) => {
    const batch = await deps.relay.batch(c.req.param('batchId') ?? '')

    if (batch?.ownerUserId !== c.get('userId')) throw notFound('Batch not found')

    return batch
  }

  app.use('*', signedIn, requireSignedInPerson, whileOn(deps))
  app.get('/:batchId', async (c) => c.json(falBatchView(await mine(c), deps.now())))
  app.post('/:batchId/approve', async (c) => {
    const body = approveBody.safeParse(await c.req.json().catch(() => null))

    if (!body.success) throw new AppError(422, 'invalid_input', 'Invalid request')
    const decided = await approveFalBatch(deps, await mine(c), body.data.digest)

    if (typeof decided === 'string') throw new AppError(...REFUSED[decided])

    return c.json(falBatchView(decided, deps.now()))
  })
  app.post('/:batchId/refuse', async (c) =>
    c.json(falBatchView(await refuseFalBatch(deps, await mine(c)), deps.now())),
  )

  return app
}

const bytesOf = async (c: Context<PassEnv>) => new Uint8Array(await c.req.arrayBuffer())

function endpointOf(c: Context<PassEnv>) {
  const { owner = '', app = '', rest } = c.req.param() as Record<string, string>

  return [owner, app, ...(rest ? [rest] : [])].join('/')
}

function queue(deps: FalRelayRouteDeps) {
  const app = new Hono<PassEnv>()

  app.use('*', whileOn(deps))
  app.use(
    '*',
    createMiddleware<PassEnv>(async (c, next) => {
      const token = PASS.exec(c.req.header('Authorization') ?? '')?.[1]
      const pass = token ? await readFalPass(deps, token) : null

      if (!pass)
        throw new AppError(
          401,
          'fal_pass_invalid',
          'This pass expired or is not valid; ask for one',
        )
      c.set('pass', pass)
      await next()
    }),
  )
  // Asked before a script writes down that it is sending, so a pass that would be refused costs nothing.
  app.get('/pass', async (c) => {
    await passKey(deps, c.get('pass'))

    const { digests, state } = c.get('pass')

    return c.json({ digests, state })
  })
  // Shows one request on the card. Whatever the state, this never sends it.
  app.on('POST', ['/pass/:owner/:app', '/pass/:owner/:app/:rest{.+}'], async (c) => {
    await showFalRequest(deps, c.get('pass'), endpointOf(c), await bytesOf(c))

    return c.json({ shown: true })
  })
  const follow = (what: FalFollow) => async (c: Context<PassEnv>) => {
    const { owner = '', app: name = '', id = '' } = c.req.param() as Record<string, string>
    const { status, answer } = await relayFollow(deps, c.get('pass'), `${owner}/${name}`, id, what)

    return c.json(answer as object, status as ContentfulStatusCode)
  }

  app.get('/:owner/:app/requests/:id/status', follow('status'))
  app.get('/:owner/:app/requests/:id', follow('result'))
  app.put('/:owner/:app/requests/:id/cancel', follow('cancel'))
  app.on('POST', ['/:owner/:app', '/:owner/:app/:rest{.+}'], async (c) => {
    return c.json(await relaySubmit(deps, c.get('pass'), endpointOf(c), await bytesOf(c)))
  })

  return app
}

export function createFalRelayRoutes(
  deps: FalRelayRouteDeps,
  signedIn: MiddlewareHandler<AuthedEnv>,
) {
  const app = new Hono()

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })
  app.route('/grants', grants(deps, signedIn))
  app.route('/batches', batches(deps, signedIn))
  app.route('/queue', queue(deps))

  return app
}
