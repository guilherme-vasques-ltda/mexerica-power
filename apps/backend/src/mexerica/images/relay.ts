// A Bot's own script sends its requests to fal.ai through this server, on its maker's saved key. The
// script holds a pass instead of the key: it lasts an hour, sends only the contents it was given
// for, each once, and asks only about what the same Bot sent. The key and the permission are read
// again at every step.
import { createHash, randomBytes } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { redactSecretsSync } from '@/lib/secrets/scan'

import { falApp, falRelayFollow, falRelaySubmit, falTicket, isFalEndpoint } from './fal'
import { imageAccess, sendOutcome } from './orders'
import { ORDER_KEPT_MS } from './store'

import type { FalFollow } from './fal'
import type { ImageDeps } from './orders'
import type { FalPass, FalRelayStore } from './relay-store'
import type { StorageBot } from '@/mexerica/bot-storage/bots'

export type FalRelayDeps = Pick<
  ImageDeps,
  | 'settings'
  | 'owned'
  | 'choices'
  | 'keys'
  | 'deletionPending'
  | 'sealer'
  | 'usage'
  | 'http'
  | 'log'
  | 'now'
> & { relay: FalRelayStore; requestsPerDay: () => number }

export const PASS_TTL_MS = 60 * 60_000
export const PASS_MAX_REQUESTS = 20

const sha256 = (...parts: (string | Uint8Array)[]) => {
  const hash = createHash('sha256')

  for (const part of parts) hash.update(part)

  return hash.digest('hex')
}

/** What a pass is given for: the model and the exact bytes of the request. */
export const falDigest = (endpoint: string, body: string | Uint8Array) =>
  sha256(`${endpoint}\n`, body)

const botOfPass = (pass: FalPass): StorageBot => ({
  teamId: pass.teamId,
  sessionId: pass.botId,
  userId: pass.ownerUserId,
})

/** A pass for these contents, or for none, to ask about what was already sent. */
export async function giveFalPass(
  deps: FalRelayDeps,
  bot: StorageBot,
  turnKey: string,
  asked: string[],
) {
  const access = await imageAccess(deps, bot)

  if (typeof access === 'string') return access
  const digests = [...new Set(asked)]
  const now = deps.now()
  const day = `fal:${now.toISOString().slice(0, 10)}`

  for (const [taken] of digests.entries()) {
    if (await deps.usage.reserve(bot, day, deps.requestsPerDay())) continue
    for (let back = 0; back < taken; back++) await deps.usage.release(bot, day)

    return 'fal_daily_limit' as const
  }
  const token = randomBytes(32).toString('base64url')
  const expiresAt = new Date(now.getTime() + PASS_TTL_MS)

  await deps.relay.give({
    _id: sha256(token),
    teamId: bot.teamId,
    botId: bot.sessionId,
    ownerUserId: bot.userId,
    turnKey,
    digests,
    expiresAt,
  })
  deps.log('mexerica.fal.pass_given', { requests: digests.length })

  return { token, expiresAt }
}

export const readFalPass = (deps: Pick<FalRelayDeps, 'relay' | 'now'>, token: string) =>
  deps.relay.pass(sha256(token), deps.now())

/** The key this pass may use now; a permission taken back stops passes already given. */
export async function passKey(deps: FalRelayDeps, pass: FalPass) {
  const access = await imageAccess(deps, botOfPass(pass))

  if (access === 'image_not_allowed')
    throw new AppError(403, 'fal_not_allowed', 'This Agent may no longer use the fal.ai key')
  if (access === 'image_key_missing')
    throw new AppError(409, 'fal_key_missing', 'There is no working fal.ai key in Settings')

  return { stored: access, key: deps.sealer.open(access.secret) }
}

const keyRefused = () =>
  new AppError(409, 'fal_key_refused', 'fal.ai did not accept the saved key; check it in Settings')

function readRequest(bytes: Uint8Array): string {
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    const input: unknown = JSON.parse(text)

    if (typeof input === 'object' && input !== null && !Array.isArray(input)) {
      const { prompt } = input as { prompt?: unknown }

      if (typeof prompt === 'string' && redactSecretsSync(prompt) !== prompt)
        throw new AppError(422, 'fal_secret', 'The text looks like it holds a password or key')

      return text
    }
  } catch (error) {
    if (error instanceof AppError) throw error
  }
  throw new AppError(422, 'fal_input_invalid', 'The request is not a JSON object')
}

/** Sends one approved request, once, and answers as fal.ai's queue does. */
export async function relaySubmit(
  deps: FalRelayDeps,
  pass: FalPass,
  endpoint: string,
  bytes: Uint8Array,
) {
  if (!isFalEndpoint(endpoint))
    throw new AppError(422, 'fal_input_invalid', 'This is not a fal.ai model')
  const digest = falDigest(endpoint, bytes)

  if (!pass.digests.includes(digest))
    throw new AppError(403, 'fal_not_approved', 'This pass was not given for this content')
  const body = readRequest(bytes)
  const { stored, key } = await passKey(deps, pass)
  const id = sha256(JSON.stringify([pass.botId, pass.turnKey, digest]))
  const app = falApp(endpoint)
  const fresh = await deps.relay.begin({
    _id: id,
    teamId: pass.teamId,
    botId: pass.botId,
    ownerUserId: pass.ownerUserId,
    app,
    purgeAt: new Date(deps.now().getTime() + ORDER_KEPT_MS),
  })

  if (!fresh)
    throw new AppError(
      409,
      'fal_already_sent',
      'This request was already sent, or may have been; check the usage on fal.ai',
    )
  const outcome = sendOutcome(await deps.http(falRelaySubmit(key, endpoint, body)))

  if ('requestId' in outcome) {
    await deps.relay.accepted(id, outcome.requestId)
    deps.log('mexerica.fal.sent', { app })

    return falTicket(app, outcome.requestId)
  }
  if (!outcome.unsent)
    throw new AppError(
      502,
      'fal_uncertain',
      'The answer from fal.ai was lost: it may have been created and charged. It is not sent again',
    )
  await deps.relay.unsent(id)
  if (outcome.problem === 'key_refused') {
    await deps.keys.mark(pass.ownerUserId, 'fal', stored.revision, 'invalid', deps.now())
    throw keyRefused()
  }
  if (outcome.problem === 'refused')
    throw new AppError(
      422,
      'fal_refused',
      'fal.ai refused this request and charged nothing; check the credit and the input',
    )
  throw new AppError(502, 'fal_unreachable', 'Could not reach fal.ai; nothing was sent')
}

/** Asks about, or cancels, a request this same Bot sent. */
export async function relayFollow(
  deps: FalRelayDeps,
  pass: FalPass,
  app: string,
  requestId: string,
  what: FalFollow,
): Promise<{ status: number; answer: unknown }> {
  const sent = await deps.relay.sent(pass.botId, requestId)

  if (sent?.app !== app || sent.ownerUserId !== pass.ownerUserId)
    throw new AppError(404, 'fal_request_unknown', 'This Agent sent no such request')
  const { key } = await passKey(deps, pass)
  const answer = await deps.http(falRelayFollow(key, app, requestId, what))

  if (!answer.ok) throw new AppError(502, 'fal_unreachable', 'Could not reach fal.ai')
  if (answer.status === 401) throw keyRefused()
  const text = new TextDecoder().decode(answer.bytes)

  try {
    if (!text.includes(key))
      return { status: answer.status, answer: text ? (JSON.parse(text) as unknown) : null }
  } catch {
    // Not what the queue answers with.
  }
  throw new AppError(502, 'fal_answer_invalid', 'fal.ai sent back something unexpected')
}
