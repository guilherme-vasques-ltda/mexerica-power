import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { createSealer } from '@/lib/byos/secrets/shared'
import { pinnedFetch } from '@/lib/net/safe-outbound'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { webhookKeyEnvs } from '../webhook-secrets'

import { bridgeLinks, live, member, unavailable } from './store'

import type { Link, Scope } from './store'
import type { EncryptedSecret } from '@/lib/byos/secrets/shared'

/**
 * The bell: when a message waits for Grok, Mexerica calls the webhook of the person's Grok routine,
 * with the key Grok gave them and no message content. Grok then fetches through the connector.
 */
export type Bell = {
  url: string
  key: EncryptedSecret
  off?: true
  /** When the next ring (or the check after the last one) is due; absent when idle. */
  dueAt?: Date
  /** A sweep holds the bell until this instant. */
  claim?: string
  claimUntil?: Date
  notifiedAt?: Date
  /** Rings sent for the messages waiting now; reset by a new message after Grok came. */
  attempts?: number
  /** Grok was rung every time and still did not come. */
  missedAt?: Date
  /** Why the last ring was not accepted, in a word. */
  failed?: 'rejected' | 'unreachable'
  /** The person asked for a test ring. */
  test?: true
  hour?: { start: Date; count: number }
}

/** The hosts a Grok routine webhook may live on: Grok's own, nothing else. */
export const BELL_HOSTS = ['grok.com', 'x.ai'] as const
/**
 * Minutes after each ring before checking whether Grok came. They add up to less than the half hour
 * a message waits, so "rung and did not come" is said while the message still waits.
 */
export const RING_CHECKS = [3, 8, 15] as const
/** A burst of messages rings once: rings are at least this far apart. */
export const RING_GAP_MS = 60_000
/** Rings per connection per hour, well under Grok's 200 runs per routine. */
export const RINGS_PER_HOUR = 20
const TICK_MS = 5_000
const CLAIM_MS = 60_000
const TIMEOUT_MS = 10_000

const sealer = createSealer({
  subject: 'Grok routine key',
  keyEnvs: webhookKeyEnvs(['LINODE_BYOK_ENCRYPTION_KEY', 'CLOUDFLARE_BYOK_ENCRYPTION_KEY']),
  keyId: () => config.byos.linode.encryptionKeyId,
  recovery: 'Paste the Grok routine key again.',
})

/** The address, if it is a Grok routine webhook: https, Grok's host, no login, port or fragment. */
export function bellUrl(raw: string): string | undefined {
  const url = URL.parse(raw.trim())

  if (
    !url ||
    raw.length > 2048 ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    url.hash ||
    !BELL_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))
  )
    return undefined

  return url.href
}

/** Grok's key, alone or as the whole "Authorization: Bearer …" line it offers to copy. */
export function bellKey(raw: string): string | undefined {
  const key = raw
    .trim()
    .replace(/^authorization:\s*/iu, '')
    .replace(/^bearer\s+/iu, '')

  return /^[\x21-\x7e]{16,512}$/u.test(key) ? key : undefined
}

export async function setBell(scope: Scope, id: string, rawUrl: string, rawKey: string) {
  const url = bellUrl(rawUrl)
  const key = bellKey(rawKey)

  if (!url || !key) throw new AppError(400, 'bridge_invalid', 'Entrada inválida.')
  if (!sealer.available()) throw unavailable()
  await member(scope)
  const bell: Bell = { url, key: sealer.seal(key) }
  const changed = await bridgeLinks().updateOne(
    {
      ...live(scope),
      _id: id,
      bearer: { $exists: true },
      $or: [{ provider: { $exists: false } }, { provider: 'grok' }],
    },
    { $set: { bell } },
  )

  if (!changed.matchedCount) throw unavailable()
}

export async function switchBell(scope: Scope, id: string, on: boolean) {
  await member(scope)
  const changed = await bridgeLinks().updateOne(
    { ...live(scope), _id: id, bell: { $exists: true } },
    on
      ? { $unset: { 'bell.off': '' } }
      : {
          $set: { 'bell.off': true as const },
          $unset: { 'bell.dueAt': '', 'bell.missedAt': '', 'bell.attempts': '' },
        },
  )

  if (!changed.matchedCount) throw unavailable()
}

/** Rings now, to try the setup; the usual gap and hourly limit still apply. */
export async function testBell(scope: Scope, id: string) {
  await member(scope)
  const changed = await bridgeLinks().updateOne(
    { ...live(scope), _id: id, bell: { $exists: true }, 'bell.off': { $ne: true } },
    [
      {
        $set: {
          'bell.dueAt': '$$NOW',
          'bell.attempts': 0,
          'bell.test': true,
        },
      },
      { $unset: ['bell.missedAt', 'bell.failed'] },
    ],
  )

  if (!changed.matchedCount) throw unavailable()
}

/** A message now waits: ring soon, unless a ring is already on its way. */
export async function ringFor(id: string) {
  await bridgeLinks().updateOne(
    {
      _id: id,
      bell: { $exists: true },
      'bell.off': { $ne: true },
      'bell.dueAt': { $exists: false },
    },
    [
      {
        $set: {
          'bell.dueAt': {
            $max: [
              '$$NOW',
              { $add: [{ $ifNull: ['$bell.notifiedAt', new Date(0)] }, RING_GAP_MS] },
            ],
          },
          'bell.attempts': 0,
        },
      },
      { $unset: ['bell.missedAt', 'bell.failed'] },
    ],
  )
}

/** What the app may know: never the address's path nor the key. */
export function bellView(link: Pick<Link, 'bell'>) {
  const bell = link.bell

  if (!bell) return { configured: false as const }

  return {
    configured: true as const,
    on: !bell.off,
    host: new URL(bell.url).hostname,
    state: bell.off
      ? ('off' as const)
      : bell.missedAt
        ? ('missed' as const)
        : bell.notifiedAt && bell.dueAt
          ? ('rung' as const)
          : ('idle' as const),
    ...(bell.notifiedAt ? { notifiedAt: bell.notifiedAt.toISOString() } : {}),
    ...(bell.failed ? { failed: bell.failed } : {}),
  }
}

type Delivery = { ok: true } | { ok: false; failed: 'rejected' | 'unreachable' }

/** One POST, with Grok's key and no message content; only 200 counts. */
export async function ring(bell: Pick<Bell, 'url' | 'key'>, waiting: number): Promise<Delivery> {
  try {
    const response = await pinnedFetch(bell.url, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${sealer.open(bell.key)}`,
        'content-type': 'application/json',
        'user-agent': 'Mexerica-Bot-Bridge/1.0',
      },
      body: JSON.stringify({ event: 'mexerica.message_waiting', waiting }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })

    await response.body?.cancel()

    return response.status === 200 ? { ok: true } : { ok: false, failed: 'rejected' }
  } catch {
    return { ok: false, failed: 'unreachable' }
  }
}

type Due = Link & { bell: Bell; mongoNow: Date }

/** What to do with a bell whose time came, given whether Grok came since the last ring. */
export function nextStep(bell: Due['bell'], waiting: number, seenAt: Date | undefined, now: Date) {
  const hour = bell.hour && now.getTime() - bell.hour.start.getTime() < 3_600_000 ? bell.hour : null

  if (!bell.test && !waiting) return 'settle' as const
  if (hour && hour.count >= RINGS_PER_HOUR) return 'later' as const
  // Grok came after the last ring and a message still waits: a newer one, so start over.
  if (bell.notifiedAt && seenAt && seenAt >= bell.notifiedAt) return 'again' as const
  if (!bell.test && (bell.attempts ?? 0) >= RING_CHECKS.length) return 'missed' as const

  return 'ring' as const
}

async function claimOne(skipTeams: readonly string[]): Promise<Due | null> {
  const claim = randomUUID()
  const now = new Date()
  const claimed = await bridgeLinks().findOneAndUpdate(
    {
      teamId: { $nin: [...skipTeams] },
      revoked: { $ne: true },
      bearer: { $exists: true },
      'bell.off': { $ne: true },
      'bell.dueAt': { $lte: now },
      $or: [{ 'bell.claimUntil': { $exists: false } }, { 'bell.claimUntil': { $lte: now } }],
      $expr: { $gt: ['$expiresAt', '$$NOW'] },
    },
    { $set: { 'bell.claim': claim, 'bell.claimUntil': new Date(now.getTime() + CLAIM_MS) } },
    { returnDocument: 'after' },
  )

  return claimed?.bell?.claim === claim ? ({ ...claimed, mongoNow: now } as Due) : null
}

async function handle(link: Due) {
  const bell = link.bell
  const now = new Date()
  const waiting = link.turns.filter((turn) => turn.state === 'pending' && turn.expiresAt > now)
  const step = nextStep(bell, waiting.length, link.seenAt, now)
  const mine = { _id: link._id, 'bell.claim': bell.claim }
  const release = { 'bell.claim': '', 'bell.claimUntil': '', 'bell.test': '' } as const

  if (step === 'settle') {
    await bridgeLinks().updateOne(mine, {
      $unset: { ...release, 'bell.dueAt': '', 'bell.attempts': '' },
    })

    return
  }
  if (step === 'missed') {
    await bridgeLinks().updateOne(mine, {
      $set: { 'bell.missedAt': now },
      $unset: { ...release, 'bell.dueAt': '' },
    })

    return
  }
  if (step === 'later') {
    const start = bell.hour?.start ?? now

    await bridgeLinks().updateOne(mine, {
      $set: { 'bell.dueAt': new Date(start.getTime() + 3_600_000) },
      $unset: release,
    })

    return
  }
  const sent = await ring(bell, Math.max(waiting.length, 1))
  const attempts = step === 'again' ? 1 : (bell.attempts ?? 0) + 1
  const sameHour =
    bell.hour && now.getTime() - bell.hour.start.getTime() < 3_600_000 ? bell.hour : undefined
  const minutes = RING_CHECKS[Math.min(attempts, RING_CHECKS.length) - 1]!

  await bridgeLinks().updateOne(mine, {
    $set: {
      'bell.attempts': attempts,
      'bell.dueAt': new Date(now.getTime() + minutes * 60_000),
      'bell.hour': { start: sameHour?.start ?? now, count: (sameHour?.count ?? 0) + 1 },
      ...(sent.ok ? { 'bell.notifiedAt': now } : { 'bell.failed': sent.failed }),
    },
    $unset: { ...release, ...(sent.ok ? { 'bell.failed': '' } : {}) },
  })
}

export async function ringDueBells(skipTeams: readonly string[] = [], limit = 10) {
  let done = 0

  for (; done < limit; done++) {
    const link = await claimOne(skipTeams)

    if (!link) break
    try {
      await handle(link)
    } catch (error) {
      logError('Bot bridge bell failed', error)
    }
  }

  return done
}

/** Runs the bells while the bridge is on; returns how to stop it. */
export function startBellSweep({
  global,
  allowed,
  disabledTeams,
}: {
  global: boolean
  allowed: readonly unknown[]
  disabledTeams: readonly string[]
}): () => void {
  if (!global && !allowed.length) return () => {}
  let running = false
  const timer = setInterval(() => {
    if (running) return
    running = true
    void ringDueBells(disabledTeams)
      .catch((error: unknown) => logError('Bot bridge bell sweep failed', error))
      .finally(() => {
        running = false
      })
  }, TICK_MS)

  return () => clearInterval(timer)
}

export { sealer as bellSealer }
