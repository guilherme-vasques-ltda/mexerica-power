// An image order up to its one send: asked for by the Bot, confirmed or canceled by its maker. The key
// and the Bot's permission are read again at every step, and an order whose sending is in doubt is
// never sent again. What follows the send is in `pursue.ts`.
import { randomUUID } from 'node:crypto'

import { redactSecretsSync } from '@/lib/secrets/scan'

import { falCancel, falSubmit, imageQuote, readRequestId, termsDigest } from './fal'
import { ORDER_KEPT_MS } from './store'

import type { ImageSize } from './fal'
import type { FalAnswer, FalHttp } from './net'
import type {
  ImageChoiceStore,
  ImageEnd,
  ImageFile,
  ImageOrder,
  ImageOrderState,
  ImageOrderStore,
  ImageUsageStore,
} from './types'
import type { MexericaImagesSettings } from '@/config/mexerica-images'
import type { StorageBot } from '@/mexerica/bot-storage/bots'
import type { StoredVoiceKey, VoiceKeySealer, VoiceKeyStore } from '@/mexerica/voice/keys'

/** The Bot's private files, as an order needs them. */
export type ImageFiles = {
  /** Whether an image of the largest size would fit now. */
  room(bot: StorageBot): Promise<boolean>
  /** Saves the bytes; `begun` is told the file before they go, and says whether to go on. */
  save(
    bot: StorageBot,
    input: { name: string; type: string; bytes: Uint8Array },
    begun: (file: ImageFile) => Promise<boolean>,
  ): Promise<ImageFile | 'no_space' | null>
  /** Whether a file whose saving began is whole. */
  saved(bot: StorageBot, file: ImageFile): Promise<boolean>
  holdUnverified(bot: StorageBot, file: ImageFile): Promise<void>
  /** Puts a file nobody will be shown in the trash. */
  drop(bot: StorageBot, file: ImageFile): Promise<void>
}

export type ImageDeps = {
  settings: () => MexericaImagesSettings
  /** The Bot is still this person's, and they are still in its team. */
  owned: (bot: StorageBot) => Promise<boolean>
  choices: Pick<ImageChoiceStore, 'bots'>
  keys: Pick<VoiceKeyStore, 'get' | 'mark'>
  /** Whether the person asked to delete the account: nothing is sent on their key from then on. */
  deletionPending: (userId: string) => Promise<boolean>
  sealer: Pick<VoiceKeySealer, 'open'>
  orders: ImageOrderStore
  usage: ImageUsageStore
  files: ImageFiles
  http: FalHttp
  log: (event: string, fields: Record<string, string | number>) => void
  now: () => Date
}

export type ImageRefusal =
  | 'image_not_allowed'
  | 'image_key_missing'
  | 'image_daily_limit'
  | 'image_no_space'
  | 'image_order_changed'
  | 'image_order_expired'
  | 'image_secret'
  | 'image_one_per_message'

export const CARD_TTL_MS = 60 * 60_000
/** Longer than sending may take, so an order still `sending` after it lost its sender. */
export const SENDING_MS = 60_000

export const botOf = (order: ImageOrder): StorageBot => ({
  teamId: order.teamId,
  sessionId: order.botId,
  userId: order.ownerUserId,
})

/** The key this Bot may create with now; or why there is none. */
export async function imageAccess(
  deps: Pick<ImageDeps, 'settings' | 'owned' | 'choices' | 'keys' | 'deletionPending'>,
  bot: StorageBot,
): Promise<StoredVoiceKey | 'image_not_allowed' | 'image_key_missing'> {
  if (!deps.settings().enabled || !(await deps.owned(bot))) return 'image_not_allowed'
  if (!(await deps.choices.bots(bot.userId)).includes(bot.sessionId)) return 'image_not_allowed'
  const key = await deps.keys.get(bot.userId, 'fal')

  if (key?.status !== 'ok') return 'image_key_missing'

  // Asked last, so a request that lands while the key is read still stops the image.
  return (await deps.deletionPending(bot.userId)) ? 'image_not_allowed' : key
}

/** The text as it is kept, shown and sent: nothing in it can hide from the person who confirms. */
export const cleanPrompt = (text: string) =>
  text
    .normalize('NFC')
    .replace(/\r\n?/gu, '\n')
    .replace(/[^\P{C}\n\u200c\u200d]/gu, '')
    .trim()

/** Keeps what the Bot asked for and opens a card. Nothing leaves the server. */
export async function proposeImage(
  deps: ImageDeps,
  bot: StorageBot,
  turn: { sessionId: string; turnKey: string },
  input: { prompt: string; size: ImageSize },
): Promise<ImageOrder | ImageRefusal> {
  const prompt = cleanPrompt(input.prompt)

  if (redactSecretsSync(prompt) !== prompt) return 'image_secret'
  const access = await imageAccess(deps, bot)

  if (typeof access === 'string') return access
  const now = deps.now()
  const terms = {
    prompt,
    size: input.size,
    ...imageQuote(input.size),
    botId: bot.sessionId,
    teamId: bot.teamId,
    ownerUserId: bot.userId,
  }
  const order: ImageOrder = {
    _id: randomUUID(),
    ...terms,
    ...turn,
    digest: termsDigest(terms),
    state: 'waiting',
    createdAt: now,
    updatedAt: now,
    expiresAt: new Date(now.getTime() + CARD_TTL_MS),
    purgeAt: new Date(now.getTime() + ORDER_KEPT_MS),
  }

  if (!(await deps.orders.create(order))) return 'image_one_per_message'
  deps.log('mexerica.images.proposed', { order_id: order._id })

  return order
}

export async function ended(
  deps: ImageDeps,
  order: ImageOrder,
  from: ImageOrderState[],
  end: ImageEnd,
  leaseId?: string,
): Promise<ImageOrder | null> {
  const done = await deps.orders.end(order._id, from, end, deps.now(), leaseId)

  if (done)
    deps.log('mexerica.images.ended', {
      order_id: order._id,
      state: end.state,
      ...(end.problem ? { problem: end.problem } : {}),
    })

  return done
}

/** What the answer to the one send says: an id, a sure refusal, or doubt. */
export function sendOutcome(answer: FalAnswer): { requestId: string } | ImageEnd {
  if (!answer.ok)
    return answer.sent
      ? { state: 'uncertain' }
      : { state: 'failed', problem: 'unreachable', unsent: true }
  const { status, bytes } = answer

  if (status >= 200 && status < 300) {
    const requestId = readRequestId(bytes)

    return requestId ? { requestId } : { state: 'uncertain' }
  }
  if (status === 401) return { state: 'failed', problem: 'key_refused', unsent: true }

  // A timeout, a conflict or a server error may come after the order was taken.
  return status >= 400 && status < 500 && ![408, 409, 425, 499].includes(status)
    ? { state: 'failed', problem: 'refused', unsent: true }
    : { state: 'uncertain' }
}

/** Asks fal.ai to stop an order. It may finish, and be charged, all the same. */
export async function stopAtFal(
  deps: Pick<ImageDeps, 'keys' | 'sealer' | 'http'>,
  order: ImageOrder,
  requestId: string,
  sentWith?: StoredVoiceKey,
) {
  const key = sentWith ?? (await deps.keys.get(order.ownerUserId, 'fal'))

  if (key) await deps.http(falCancel(deps.sealer.open(key.secret), requestId))
}

/** Sends a claimed order, once. */
async function send(deps: ImageDeps, order: ImageOrder, day: string): Promise<ImageOrder | null> {
  const bot = botOf(order)
  const access = await imageAccess(deps, bot)

  if (typeof access === 'string') {
    await deps.usage.release(bot, day)

    return ended(deps, order, ['sending'], { state: 'failed', problem: 'revoked', unsent: true })
  }
  const outcome = sendOutcome(await deps.http(falSubmit(deps.sealer.open(access.secret), order)))

  if ('requestId' in outcome) {
    const running = await deps.orders.accepted(order._id, outcome.requestId, deps.now())

    // With the key it was sent with: an account deleted meanwhile no longer keeps one.
    if (!running) await stopAtFal(deps, order, outcome.requestId, access).catch(() => undefined)

    return running
  }
  if (outcome.problem === 'key_refused')
    await deps.keys.mark(order.ownerUserId, 'fal', access.revision, 'invalid', deps.now())
  if (outcome.unsent) await deps.usage.release(bot, day)

  return ended(deps, order, ['sending'], outcome)
}

/**
 * The person's yes to exactly what the card showed. An order no longer open is answered as it is,
 * so a second yes changes nothing.
 */
export async function confirmImage(
  deps: ImageDeps,
  order: ImageOrder,
  digest: string,
): Promise<ImageOrder | ImageRefusal> {
  const now = deps.now()
  const current = async () => (await deps.orders.get(order._id)) ?? order

  if (order.state !== 'waiting') return order
  if (order.expiresAt <= now) return 'image_order_expired'
  // Read anew from what is kept and from today's price, so nothing changed since the card.
  const kept = [digest, termsDigest(order), termsDigest({ ...order, ...imageQuote(order.size) })]

  if (kept.some((one) => one !== order.digest)) return 'image_order_changed'
  const bot = botOf(order)
  const access = await imageAccess(deps, bot)

  if (typeof access === 'string') return access
  if (!(await deps.files.room(bot))) return 'image_no_space'
  const day = now.toISOString().slice(0, 10)

  if (!(await deps.usage.reserve(bot, day, deps.settings().perDay))) {
    const latest = await current()

    return latest.state === 'waiting' ? 'image_daily_limit' : latest
  }
  const claimed = await deps.orders.claim(
    order._id,
    order.digest,
    now,
    new Date(now.getTime() + SENDING_MS),
  )

  if (!claimed) {
    await deps.usage.release(bot, day)

    return current()
  }

  return (await send(deps, claimed, day)) ?? (await current())
}

/** Closes a card, or gives up on an order already sent, which may still be charged. */
export async function cancelImage(deps: ImageDeps, order: ImageOrder): Promise<ImageOrder> {
  const canceled = await ended(deps, order, ['waiting', 'sending', 'running'], {
    state: 'canceled',
  })

  if (canceled?.requestId)
    await stopAtFal(deps, canceled, canceled.requestId).catch(() => undefined)

  return canceled ?? (await deps.orders.get(order._id)) ?? order
}

/** What the person's app sees of an order. No request id and no address of fal.ai's. */
export function imageOrderView(order: ImageOrder, now: Date) {
  const expired = order.state === 'waiting' && order.expiresAt <= now

  return {
    id: order._id,
    botId: order.botId,
    teamId: order.teamId,
    prompt: order.prompt,
    size: order.size,
    width: order.width,
    height: order.height,
    maxCostUsd: order.maxCostMicros / 1_000_000,
    digest: order.digest,
    state: expired ? ('expired' as const) : order.state,
    ...(order.problem ? { problem: order.problem } : {}),
    mayHaveCharged: order.sentAt !== undefined,
    expiresAt: order.expiresAt.toISOString(),
    ...(order.state === 'ready' && order.file ? { file: order.file } : {}),
  }
}
