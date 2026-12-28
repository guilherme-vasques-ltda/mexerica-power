// `/mexerica-images` (MEP-1599): a person's fal.ai key, the Bots let in, and the cards they confirm.
// Every route needs the person signed in to the app: a Bot may hold any other token of theirs.
import { randomUUID } from 'node:crypto'

import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { requireSignedInPerson } from '@/mexerica/support-tickets/session'
import { canSeal, voiceKeyText, voiceKeyView } from '@/mexerica/voice/keys'

import { falFileToken, IMAGE_MODEL_NAME, IMAGE_SIZE_NAMES, readFileToken } from './fal'
import { cancelImage, confirmImage, imageOrderView } from './orders'

import type { ImageDeps, ImageRefusal } from './orders'
import type { ImageChoiceStore, ImageOrder } from './types'
import type { AuthedEnv, OwnedBot } from '@/mexerica/bot-storage/access'
import type { VoiceKeySealer, VoiceKeyStatus, VoiceKeyStore } from '@/mexerica/voice/keys'
import type { Context, MiddlewareHandler } from 'hono'

type Ctx = Context<AuthedEnv>

export type ImageRouteDeps = ImageDeps & {
  choices: ImageChoiceStore
  keys: VoiceKeyStore
  sealer: VoiceKeySealer
  ownedBot: (c: Ctx, botId: string) => Promise<OwnedBot | null>
  removeAll: (userId: string) => Promise<void>
  /** Goes on asking about an order after the answer left. */
  follow: (orderId: string) => void
}

export const IMAGE_KEY_CHECKS_PER_HOUR = 30
const HOUR_MS = 60 * 60 * 1000

const keyBody = z.object({ key: z.unknown().optional() })
const botBody = z.object({ allowed: z.boolean() }).strict()
const confirmBody = z.object({ digest: z.string().regex(/^[0-9a-f]{64}$/u) }).strict()

const notFound = (message: string) => new AppError(404, 'not_found', message)

const REFUSED: Record<ImageRefusal, [409 | 410 | 422 | 429, string]> = {
  image_not_allowed: [409, 'This Bot may not create images'],
  image_key_missing: [409, 'Save a working fal.ai key first'],
  image_daily_limit: [429, 'This Bot reached its images for today'],
  image_no_space: [409, "There is no room in the Bot's files"],
  image_order_changed: [409, 'This request changed; ask the Bot for a new card'],
  image_order_expired: [410, 'This card expired: nothing was sent'],
  image_secret: [422, 'The text looks like it holds a password or key'],
  image_one_per_message: [409, 'One image per message'],
}

async function body<T>(c: Ctx, schema: z.ZodType<T>): Promise<T> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null))

  if (!parsed.success) throw new AppError(422, 'invalid_input', 'Invalid image request')

  return parsed.data
}

/** `signedIn` is the server's own sign-in check, handed in where the routes are mounted. */
export function createImageRoutes(deps: ImageRouteDeps, signedIn: MiddlewareHandler<AuthedEnv>) {
  const app = new Hono<AuthedEnv>()
  // An account being deleted keeps no key, even one saved while the request was made.
  const refuseDeleted = async (userId: string) => {
    if (!(await deps.deletionPending(userId))) return
    await deps.removeAll(userId)
    throw new AppError(409, 'account_deletion_pending', 'This account is being deleted')
  }
  const check = async (userId: string, key: string): Promise<VoiceKeyStatus> => {
    if (!(await deps.keys.reserve(`image-key-check:${userId}`, IMAGE_KEY_CHECKS_PER_HOUR, HOUR_MS)))
      throw new AppError(429, 'image_key_checks_limited', 'Too many key checks; try again later')
    const answer = await deps.http(falFileToken(key))

    if (answer.ok && (answer.status === 401 || answer.status === 403)) return 'invalid'
    // A page in between may answer 200: only a token proves the key.
    if (answer.ok && answer.status < 300 && readFileToken(answer.bytes)) return 'ok'
    throw new AppError(502, 'image_unreachable', 'Could not check the key with fal.ai')
  }
  const view = async (userId: string) => {
    const [bots, keys] = await Promise.all([deps.choices.bots(userId), deps.keys.list(userId)])

    return { keys: keys.map(voiceKeyView), bots }
  }
  const mine = async (c: Ctx): Promise<ImageOrder> => {
    const order = await deps.orders.get(c.req.param('id') ?? '')

    if (!order || order.ownerUserId !== c.get('userId')) throw notFound('Image not found')

    return order
  }

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })
  app.use('*', signedIn, requireSignedInPerson)

  app.get('/capabilities', (c) => {
    const { enabled, perDay } = deps.settings()

    return c.json(
      enabled && canSeal(deps.sealer)
        ? { images: { model: IMAGE_MODEL_NAME, sizes: IMAGE_SIZE_NAMES, perDay } }
        : {},
    )
  })
  // A saved key can always be removed, even once the server stopped offering images.
  app.delete('/key', async (c) => {
    await deps.keys.remove(c.get('userId'), 'fal')

    return c.json(await view(c.get('userId')))
  })

  app.use(
    '*',
    createMiddleware<AuthedEnv>(async (c, next) => {
      if (!deps.settings().enabled) throw notFound('Images are not available')
      await refuseDeleted(c.get('userId'))
      await next()
    }),
  )

  app.get('/', async (c) => c.json(await view(c.get('userId'))))
  app.put('/key', async (c) => {
    const userId = c.get('userId')
    const key = voiceKeyText((await body(c, keyBody)).key, 'image_key_malformed')
    const secret = deps.sealer.seal(key)

    if ((await check(userId, key)) === 'invalid')
      throw new AppError(422, 'image_key_invalid', 'fal.ai did not accept this key')
    const now = deps.now()

    await deps.keys.put({
      userId,
      provider: 'fal',
      secret,
      revision: randomUUID(),
      last4: key.slice(-4),
      status: 'ok',
      checkedAt: now,
      updatedAt: now,
    })
    // The deletion request may have landed while fal.ai checked the key.
    await refuseDeleted(userId)

    return c.json(await view(userId))
  })
  app.post('/key/test', async (c) => {
    const userId = c.get('userId')
    const stored = await deps.keys.get(userId, 'fal')

    if (!stored) throw new AppError(404, 'image_key_missing', 'No fal.ai key saved')
    const status = await check(userId, deps.sealer.open(stored.secret))

    await deps.keys.mark(userId, 'fal', stored.revision, status, deps.now())

    return c.json(await view(userId))
  })
  app.put('/bots/:botId', async (c) => {
    const bot = await deps.ownedBot(c, c.req.param('botId'))

    if (!bot) throw notFound('Bot not found')
    await deps.choices.allowBot(bot.userId, bot.botId, (await body(c, botBody)).allowed)

    return c.json(await view(bot.userId))
  })

  app.get('/orders/:id', async (c) => c.json(imageOrderView(await mine(c), deps.now())))
  app.post('/orders/:id/confirm', async (c) => {
    const { digest } = await body(c, confirmBody)
    const order = await confirmImage(deps, await mine(c), digest)

    if (typeof order === 'string') {
      const [status, message] = REFUSED[order]

      throw new AppError(status, order, message)
    }
    if (order.state === 'running') deps.follow(order._id)

    return c.json(imageOrderView(order, deps.now()))
  })
  app.post('/orders/:id/cancel', async (c) =>
    c.json(imageOrderView(await cancelImage(deps, await mine(c)), deps.now())),
  )

  return app
}
