// The answer itself. A signed-in person's extension asks for it right after the save; the server
// checks the limits, keeps one answer per post and person, and later, once the save is in the
// conversation and the person's "@mexericabot" reply is visible on X, likes the saved post and
// answers that reply (X lets the bot answer only a post that summoned it). Nothing here can make
// a save fail: every error ends quietly in the row's status and the logs.
import { logError, logEvent } from '@/lib/observability'

import { ackLanguage, ackTexts } from './words'
import { XApiError } from './x-api'

import type { BotAccess } from './bot-access'
import type { XClient, XMention } from './x-api'

/** When the job looks for the saved post and the person's reply, after the request. */
export const ACK_DELAYS_MS = [15_000, 45_000, 120_000] as const
const MENTION_LOOKBACK_MS = 10 * 60 * 1000
const HOUR = 60 * 60 * 1000
const CREDITS_PAUSE_MS = HOUR

export type AckStatus =
  | 'pending'
  | 'answered'
  | 'not_saved'
  | 'no_mention'
  | 'ambiguous'
  | 'not_connected'
  | 'duplicate'
  | 'rate_limited'
  | 'no_credits'
  | 'failed'

export type AckRow = {
  _id: string
  userId: string
  teamId: string
  sessionId: string
  postId: string
  /** The X account the person linked: only its mention can be answered. */
  xUserId: string
  /** What the person typed in their reply, to find it among the bot's mentions. */
  replyText: string
  /** The quota buckets this row holds, given back when nothing was posted. */
  quota: string[]
  locale?: string
  status: AckStatus
  mentionId?: string
  replyId?: string
  liked?: boolean
  createdAt: Date
  updatedAt: Date
  expiresAt: Date
}

export type QuotaBucket = { id: string; limit: number; expiresAt: Date }

export type AckStore = {
  /** Takes one unit from every bucket at once, or none when any is spent. */
  reserve(buckets: QuotaBucket[]): Promise<boolean>
  release(ids: string[]): Promise<void>
  /** False when the person already asked for this post. */
  insert(row: AckRow): Promise<boolean>
  /** False when another row already answered this mention. */
  claimMention(id: string, mentionId: string): Promise<boolean>
  finish(id: string, status: AckStatus, extra?: Partial<AckRow>): Promise<void>
}

export type AckLimits = { perUserPerHour: number; perUserPerDay: number; globalPerHour: number }

/** Process-wide state X imposes: a pause after a 429 or an empty balance, and likes it refused. */
export type AckGate = { pausedUntil: number; likesOff: boolean; creditsAlertedAt: number }

export const liveGate: AckGate = { pausedUntil: 0, likesOff: false, creditsAlertedAt: 0 }

export type AckDeps = {
  enabled: () => boolean
  limits: AckLimits
  like: boolean
  store: AckStore
  gate: AckGate
  access: () => Promise<BotAccess | null>
  expireAccess: (version: number) => Promise<void>
  x: Pick<XClient, 'mentions' | 'like' | 'reply'>
  /** The saved post is in the person's conversation. */
  saved: (row: AckRow) => Promise<boolean>
  /** The X account the person linked, if any. */
  linkedXUser: (userId: string) => Promise<string | null>
  schedule: (run: () => void, ms: number) => void
  now?: () => Date
}

export type AckRequest = {
  userId: string
  teamId: string
  sessionId: string
  postId: string
  replyText: string
  locale?: string
}

export type AckAnswer = 'scheduled' | 'off' | 'paused' | 'not_linked' | 'limited' | 'duplicate'

const RETENTION_MS = 30 * 24 * HOUR

export const ackId = (postId: string, userId: string) => `${postId}:${userId}`

function normalize(text: string): string {
  return text
    .replace(/https?:\/\/\S+/giu, ' ')
    .replace(/@[a-z0-9_]{1,15}/giu, ' ')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/**
 * The person's reply among the bot's mentions: written by their linked X account, in reply to the
 * saved post, after the save began and with the text they typed. Two such replies are ambiguous.
 */
export function findMention(
  mentions: XMention[],
  row: Pick<AckRow, 'xUserId' | 'postId' | 'replyText' | 'createdAt'>,
): XMention | 'ambiguous' | null {
  const typed = normalize(row.replyText)
  const since = row.createdAt.getTime() - MENTION_LOOKBACK_MS
  const found = mentions.filter(
    (mention) =>
      mention.authorId === row.xUserId &&
      mention.repliedTo === row.postId &&
      Date.parse(mention.createdAt ?? '') >= since &&
      normalize(mention.text).includes(typed),
  )

  return found.length > 1 ? 'ambiguous' : (found[0] ?? null)
}

function buckets(userId: string, now: Date, limits: AckLimits): QuotaBucket[] {
  const at = now.getTime()
  const bucket = (name: string, size: number, limit: number) => {
    const window = Math.floor(at / size)

    return { id: `${name}:${String(window)}`, limit, expiresAt: new Date((window + 2) * size) }
  }

  return [
    bucket(`user-hour:${userId}`, HOUR, limits.perUserPerHour),
    bucket(`user-day:${userId}`, 24 * HOUR, limits.perUserPerDay),
    bucket('global-hour', HOUR, limits.globalPerHour),
  ]
}

export async function requestAck(deps: AckDeps, request: AckRequest): Promise<AckAnswer> {
  const now = deps.now?.() ?? new Date()

  if (!deps.enabled()) return 'off'
  if (deps.gate.pausedUntil > now.getTime()) return 'paused'
  const xUserId = await deps.linkedXUser(request.userId)

  if (!xUserId) return 'not_linked'
  const quota = buckets(request.userId, now, deps.limits)

  if (!(await deps.store.reserve(quota))) return 'limited'
  const row: AckRow = {
    _id: ackId(request.postId, request.userId),
    ...request,
    xUserId,
    quota: quota.map((bucket) => bucket.id),
    replyText: request.replyText.slice(0, 1_000),
    status: 'pending',
    createdAt: now,
    updatedAt: now,
    expiresAt: new Date(now.getTime() + RETENTION_MS),
  }

  if (!(await deps.store.insert(row))) {
    await deps.store.release(row.quota)

    return 'duplicate'
  }
  deps.schedule(() => void runAck(deps, row, 0), ACK_DELAYS_MS[0])

  return 'scheduled'
}

function alertCredits(deps: AckDeps, now: number) {
  if (now - deps.gate.creditsAlertedAt < CREDITS_PAUSE_MS) return
  deps.gate.creditsAlertedAt = now
  logEvent('error', 'mexerica_x_bot_credits_depleted', {
    action: 'Add credits to the X developer account; answers resume on their own',
  })
}

async function likeSaved(deps: AckDeps, access: BotAccess, postId: string): Promise<boolean> {
  if (!deps.like || deps.gate.likesOff) return false
  try {
    await deps.x.like(access.token, access.botUserId, postId)

    return true
  } catch (error) {
    if (!(error instanceof XApiError) || error.kind === 'other') return false
    if (error.kind !== 'forbidden') throw error
    // X takes likes off self-serve plans; stop asking until the server restarts.
    deps.gate.likesOff = true
    logEvent('warn', 'mexerica_x_bot_likes_refused', { status: error.status })

    return false
  }
}

async function answer(deps: AckDeps, access: BotAccess, mention: XMention, row: AckRow) {
  const texts = ackTexts(ackLanguage(mention.lang, row.locale), mention.id).slice(0, 2)

  for (const [index, text] of texts.entries()) {
    try {
      return await deps.x.reply(access.token, text, mention.id)
    } catch (error) {
      if (!(error instanceof XApiError) || error.kind !== 'duplicate' || index === texts.length - 1)
        throw error
    }
  }

  return ''
}

export async function runAck(deps: AckDeps, row: AckRow, attempt: number): Promise<void> {
  const now = () => deps.now?.() ?? new Date()
  /** Ends the row; nothing was posted, so its quota goes back. */
  const unposted = async (status: AckStatus) => {
    await deps.store.finish(row._id, status, { updatedAt: now() })
    await deps.store.release(row.quota)
  }
  const again = async (status: AckStatus) => {
    const next = ACK_DELAYS_MS[attempt + 1]

    if (next === undefined) return unposted(status)
    deps.schedule(() => void runAck(deps, row, attempt + 1), next - ACK_DELAYS_MS[attempt]!)
  }
  let access: BotAccess | null = null
  /** A reply X may have taken: its quota is kept. */
  let replying = false

  try {
    if (deps.gate.pausedUntil > now().getTime()) return await unposted('rate_limited')
    if (!(await deps.saved(row))) return await again('not_saved')
    access = await deps.access()
    if (!access) return await unposted('not_connected')
    const mentions = await deps.x.mentions(
      access.token,
      access.botUserId,
      new Date(row.createdAt.getTime() - MENTION_LOOKBACK_MS),
    )
    const mention = findMention(mentions, row)

    if (mention === 'ambiguous') return await unposted('ambiguous')
    if (!mention) return await again('no_mention')
    if (!(await deps.store.claimMention(row._id, mention.id))) return await unposted('duplicate')
    const liked = await likeSaved(deps, access, row.postId)

    replying = true
    const replyId = await answer(deps, access, mention, row)

    await deps.store.finish(row._id, 'answered', { replyId, liked, updatedAt: now() })
  } catch (error) {
    let status: AckStatus = 'failed'

    if (error instanceof XApiError && error.kind === 'rate_limited') {
      deps.gate.pausedUntil = Math.max(deps.gate.pausedUntil, error.retryAt ?? 0)
      status = 'rate_limited'
    } else if (error instanceof XApiError && error.kind === 'credits') {
      deps.gate.pausedUntil = Math.max(deps.gate.pausedUntil, now().getTime() + CREDITS_PAUSE_MS)
      alertCredits(deps, now().getTime())
      status = 'no_credits'
    } else {
      if (error instanceof XApiError && error.kind === 'auth' && access)
        await deps.expireAccess(access.version).catch(() => {})
      logError('mexerica_x_bot_answer_failed', error, {}, 'warn')
    }
    const definite = error instanceof XApiError && error.kind !== 'other'

    await (
      replying && !definite
        ? deps.store.finish(row._id, status, { updatedAt: now() })
        : unposted(status)
    ).catch(() => {})
  }
}
