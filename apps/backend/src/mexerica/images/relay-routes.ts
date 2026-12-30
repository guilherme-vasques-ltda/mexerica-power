// `/mexerica-fal`: the person's yes for a Bot to send its own requests on their saved fal.ai key
// (`/grants`, from their signed-in app only), and the way those requests go (`/queue`, with a pass).
import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { requireSignedInPerson } from '@/mexerica/support-tickets/session'

import { passKey, readFalPass, relayFollow, relaySubmit } from './relay'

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

    return c.json({ digests: c.get('pass').digests })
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
    const { owner = '', app: name = '', rest } = c.req.param() as Record<string, string>
    const endpoint = [owner, name, ...(rest ? [rest] : [])].join('/')
    const bytes = new Uint8Array(await c.req.arrayBuffer())

    return c.json(await relaySubmit(deps, c.get('pass'), endpoint, bytes))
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
  app.route('/queue', queue(deps))

  return app
}
