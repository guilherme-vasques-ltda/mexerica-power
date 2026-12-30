import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { createSealer } from '@/lib/byos/secrets/shared'
import { pinnedFetch } from '@/lib/net/safe-outbound'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { webhookKeyEnvs } from '../webhook-secrets'

import { RING_CHECKS, RING_GAP_MS, bellKey, bellUrl, nextStep } from './bell-rules'
import { bridgeLinks, live, member, sweepScope, unavailable } from './store'
import { canFetch } from './turn-deadline'

import type { Bell } from './bell-rules'
import type { Link, Scope } from './store'

const CLAIM_MS = 60_000
const TIMEOUT_MS = 10_000
type Pairs = readonly Scope[]

const sealer = createSealer({
  subject: 'Grok routine key',
  keyEnvs: webhookKeyEnvs(['LINODE_BYOK_ENCRYPTION_KEY', 'CLOUDFLARE_BYOK_ENCRYPTION_KEY']),
  keyId: () => config.byos.linode.encryptionKeyId,
  recovery: 'Paste the Grok routine key again.',
})

export class BellSetupError extends AppError {}

export async function setBell(scope: Scope, id: string, rawUrl: string, rawKey: string) {
  const url = bellUrl(rawUrl)
  const key = bellKey(rawKey)

  if (!url)
    throw new BellSetupError(
      400,
      'bridge_bell_invalid_url',
      'Copie o endereço do webhook da rotina do Grok.',
    )
  if (!key)
    throw new BellSetupError(
      400,
      'bridge_bell_invalid_key',
      'Copie a chave do webhook da rotina do Grok.',
    )
  await member(scope)
  if (!sealer.available())
    throw new BellSetupError(
      503,
      'bridge_bell_encryption_unavailable',
      'O servidor não está configurado para guardar a chave da rotina.',
    )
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
          $unset: {
            'bell.dueAt': '',
            'bell.missedAt': '',
            'bell.attempts': '',
            'bell.lastAttemptIds': '',
            'bell.test': '',
          },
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
      { $unset: ['bell.missedAt', 'bell.failed', 'bell.lastAttemptIds'] },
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
      $or: [{ 'bell.dueAt': { $exists: false } }, { 'bell.attempts': { $exists: false } }],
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
      { $unset: ['bell.missedAt', 'bell.failed', 'bell.lastAttemptIds'] },
    ],
  )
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

type Due = Link & { bell: Bell }

async function claimOne(skipTeams: readonly string[], allowed?: Pairs): Promise<Due | null> {
  const claim = randomUUID()
  const now = new Date()
  const claimed = await bridgeLinks().findOneAndUpdate(
    {
      ...sweepScope(skipTeams, allowed),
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

  return claimed?.bell?.claim === claim ? (claimed as Due) : null
}

async function handle(link: Due) {
  const bell = link.bell
  const now = new Date()

  if (
    !(await bridgeLinks().findOne(
      { _id: link._id, 'bell.claim': bell.claim, revoked: { $ne: true } },
      { projection: { _id: 1 } },
    ))
  )
    return
  const active = link.turns.filter(
    (turn) =>
      turn.expiresAt > now &&
      link.grants.some(
        (grant) => !grant.paused && grant.channel === turn.channel && grant.epoch === turn.epoch,
      ),
  )
  const waiting = active.filter((turn) => canFetch(turn, now))
  const ids = waiting.map((turn) => turn.id)
  const step = nextStep(bell, ids, now)
  const mine = { _id: link._id, 'bell.claim': bell.claim }
  const release = { 'bell.claim': '', 'bell.claimUntil': '', 'bell.test': '' } as const

  if (step === 'settle') {
    // A Bot that fetched and went silent needs a new signal when the first lease ends.
    const next = active
      .flatMap((turn) => (turn.state === 'claimed' && turn.claimUntil ? [turn.claimUntil] : []))
      .sort((a, b) => a.getTime() - b.getTime())[0]

    await bridgeLinks().updateOne(mine, {
      ...(next && { $set: { 'bell.dueAt': next } }),
      $unset: { ...release, ...(!next && { 'bell.dueAt': '' as const }), 'bell.attempts': '' },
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
  const acceptedAt = new Date()
  const track = sent.ok && ids.length > 0
  const attempts = step === 'again' ? 1 : (bell.attempts ?? 0) + 1
  const sameHour =
    bell.hour && now.getTime() - bell.hour.start.getTime() < 3_600_000 ? bell.hour : undefined
  const minutes = RING_CHECKS[Math.min(attempts, RING_CHECKS.length) - 1]!

  await bridgeLinks().updateOne(
    mine,
    {
      $set: {
        'bell.attempts': attempts,
        'bell.lastAttemptIds': ids,
        'bell.dueAt': new Date(now.getTime() + minutes * 60_000),
        'bell.hour': { start: sameHour?.start ?? now, count: (sameHour?.count ?? 0) + 1 },
        ...(sent.ok ? { 'bell.notifiedAt': acceptedAt } : { 'bell.failed': sent.failed }),
        ...(track && { 'turns.$[target].noticeAcceptedAt': acceptedAt }),
      },
      $unset: { ...release, ...(sent.ok ? { 'bell.failed': '' } : {}) },
    },
    track
      ? {
          arrayFilters: [
            {
              'target.id': { $in: ids },
              'target.expiresAt': { $gt: acceptedAt },
              'target.state': { $ne: 'canceled' },
              'target.noticeAcceptedAt': { $exists: false },
            },
          ],
        }
      : undefined,
  )
}

export async function ringDueBells(skipTeams: readonly string[] = [], limit = 10, allowed?: Pairs) {
  let done = 0

  for (; done < limit; done++) {
    const link = await claimOne(skipTeams, allowed)

    if (!link) break
    try {
      await handle(link)
    } catch (error) {
      logError('Bot bridge bell failed', error)
    }
  }

  return done
}

export { sealer as bellSealer }
export {
  BELL_HOSTS,
  RING_CHECKS,
  RING_GAP_MS,
  RINGS_PER_HOUR,
  bellKey,
  bellUrl,
  bellView,
  nextStep,
} from './bell-rules'
export type { Bell } from './bell-rules'
