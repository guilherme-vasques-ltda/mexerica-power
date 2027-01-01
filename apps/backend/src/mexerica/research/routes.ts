// `/mexerica-research` (MEP-1598): a person's research keys, the one service in use and the Bots let
// into each. Three separate acts: saving a key picks nothing, and picking a service lets no Bot in.
import { randomUUID } from 'node:crypto'

import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { requireKeyOwner } from '@/mexerica/voice/key-owner'
import { canSeal, voiceKeyText, voiceKeyView } from '@/mexerica/voice/keys'

import { correctionRequest } from './correction-route'
import { RESEARCH_ADAPTERS, RESEARCH_SERVICES, researchService } from './services'
import { sourceRoutes } from './sources/routes'

import type { CorrectionDeps } from './correction'
import type { ResearchHttp } from './run'
import type { ResearchService } from './services'
import type { ManagedSourceDeps } from './sources/refresh'
import type { ResearchChoiceStore } from './store'
import type { MexericaResearchSettings } from '@/config/mexerica-research'
import type { AuthedEnv, OwnedBot } from '@/mexerica/bot-storage/access'
import type { VoiceKeySealer, VoiceKeyStatus, VoiceKeyStore } from '@/mexerica/voice/keys'
import type { Context, MiddlewareHandler } from 'hono'

type Ctx = Context<AuthedEnv>

export type ResearchRouteDeps = {
  settings: () => MexericaResearchSettings
  choices: ResearchChoiceStore
  keys: VoiceKeyStore
  sealer: VoiceKeySealer
  http: ResearchHttp
  ownedBot: (c: Ctx, botId: string) => Promise<OwnedBot | null>
  /** An account being deleted keeps no key, even one saved while the request was made. */
  deletionPending: (userId: string) => Promise<boolean>
  removeAll: (userId: string) => Promise<void>
  now: () => Date
  correction?: { available: () => boolean; deps: CorrectionDeps }
  sources?: ManagedSourceDeps
}

export const RESEARCH_KEY_CHECKS_PER_HOUR = 30
const HOUR_MS = 60 * 60 * 1000

const activeBody = z.object({ service: z.enum(RESEARCH_SERVICES).nullable() }).strict()
const keyBody = z.object({ key: z.unknown().optional() })
const botBody = z
  .object({
    services: z.object({ exa: z.boolean(), firecrawl: z.boolean() }).partial().strict(),
  })
  .strict()

const notFound = (message: string) => new AppError(404, 'not_found', message)
const keyMissing = () => new AppError(404, 'research_key_missing', 'No key saved for this service')

async function body<T>(c: Ctx, schema: z.ZodType<T>): Promise<T> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null))

  if (!parsed.success) throw new AppError(422, 'invalid_input', 'Invalid research settings')

  return parsed.data
}

function serviceOf(c: Ctx): ResearchService {
  const value = c.req.param('service') ?? ''

  if (!researchService(value)) throw notFound('Unknown research service')

  return value
}

/** `signedIn` is the server's own sign-in check, handed in where the routes are mounted. */
export function createResearchRoutes(
  deps: ResearchRouteDeps,
  signedIn: MiddlewareHandler<AuthedEnv>,
) {
  const app = new Hono<AuthedEnv>()
  const refuseDeleted = async (userId: string) => {
    if (!(await deps.deletionPending(userId))) return
    await deps.removeAll(userId)
    throw new AppError(409, 'account_deletion_pending', 'This account is being deleted')
  }
  const check = async (
    userId: string,
    service: ResearchService,
    key: string,
  ): Promise<VoiceKeyStatus> => {
    const bucket = `research-key-check:${userId}`

    if (!(await deps.keys.reserve(bucket, RESEARCH_KEY_CHECKS_PER_HOUR, HOUR_MS)))
      throw new AppError(429, 'research_key_checks_limited', 'Too many key checks; try again later')
    const adapter = RESEARCH_ADAPTERS[service]
    // Only the status counts: the service's own answer may echo the key.
    const res = await deps.http(adapter.check(key))
    const works = res.ok ? adapter.checked(res.status) : null

    if (works === null)
      throw new AppError(502, 'research_unreachable', 'Could not check the key with the service')

    return works ? 'ok' : 'invalid'
  }
  const view = async (userId: string) => {
    const [choice, keys] = await Promise.all([deps.choices.read(userId), deps.keys.list(userId)])

    return {
      active: choice.active,
      keys: keys.map(voiceKeyView),
      bots: choice.bots,
    }
  }

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })
  app.use('*', signedIn, requireKeyOwner)

  app.get('/capabilities', (c) => {
    const { enabled, callsPerTurn, callsPerDay } = deps.settings()

    return c.json(
      enabled && canSeal(deps.sealer)
        ? {
            research: {
              services: RESEARCH_SERVICES,
              callsPerTurn,
              callsPerDay,
              ...(deps.correction?.available() && { correctionCheck: true }),
              ...(deps.sources ? { managedSources: true } : {}),
            },
          }
        : {},
    )
  })
  // A saved key can always be removed, even once the server stopped offering research.
  app.delete('/keys/:service', async (c) => {
    const service = serviceOf(c)
    const userId = c.get('userId')

    await deps.keys.remove(userId, service)
    // A key saved later must not put the service back in use on its own.
    await deps.choices.clearActive(userId, service)

    return c.json(await view(userId))
  })

  app.use(
    '*',
    createMiddleware<AuthedEnv>(async (c, next) => {
      if (!deps.settings().enabled) throw notFound('Research is not available')
      await refuseDeleted(c.get('userId'))
      await next()
    }),
  )

  app.post('/corrections', (c) => correctionRequest(c, deps))
  app.get('/', async (c) => c.json(await view(c.get('userId'))))
  app.put('/active', async (c) => {
    const userId = c.get('userId')
    const { service } = await body(c, activeBody)

    if (service && (await deps.keys.get(userId, service))?.status !== 'ok')
      throw new AppError(409, 'research_key_missing', 'Save a working key for this service first')
    await deps.choices.setActive(userId, service)

    return c.json(await view(userId))
  })
  app.put('/keys/:service', async (c) => {
    const service = serviceOf(c)
    const userId = c.get('userId')
    const key = voiceKeyText((await body(c, keyBody)).key, 'research_key_malformed')
    const secret = deps.sealer.seal(key)

    if ((await check(userId, service, key)) === 'invalid')
      throw new AppError(422, 'research_key_invalid', 'The service did not accept this key')
    const now = deps.now()

    await deps.keys.put({
      userId,
      provider: service,
      secret,
      revision: randomUUID(),
      last4: key.slice(-4),
      status: 'ok',
      checkedAt: now,
      updatedAt: now,
    })
    // The deletion request may have landed while the service checked the key.
    await refuseDeleted(userId)

    return c.json(await view(userId))
  })
  app.post('/keys/:service/test', async (c) => {
    const service = serviceOf(c)
    const userId = c.get('userId')
    const stored = await deps.keys.get(userId, service)

    if (!stored) throw keyMissing()
    const status = await check(userId, service, deps.sealer.open(stored.secret))

    await deps.keys.mark(userId, service, stored.revision, status, deps.now())

    return c.json(await view(userId))
  })

  app.put('/bots/:botId', async (c) => {
    const bot = await deps.ownedBot(c, c.req.param('botId'))

    if (!bot) throw notFound('Bot not found')
    const { services } = await body(c, botBody)

    for (const service of RESEARCH_SERVICES) {
      const allowed = services[service]

      if (allowed !== undefined)
        await deps.choices.allowBot(bot.userId, service, bot.botId, allowed)
    }

    return c.json(await view(bot.userId))
  })

  if (deps.sources) app.route('/', sourceRoutes(deps, deps.sources))

  return app
}
