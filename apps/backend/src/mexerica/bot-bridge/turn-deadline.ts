import { parseUtcCron } from '@/lib/cron'

import type { Link, Turn } from './store'

export const DEFAULT_DOTS_HOURS = { from: 9, to: 17, timeZone: 'America/Sao_Paulo' }
const MUSE_EVERY_MINUTES = 15
const REPLY_MINUTES = 30

/** Let a polling Bot miss one check-in and still have half an hour to answer. */
export function turnMinutes(link: Pick<Link, 'provider' | 'schedule'>, now: Date): number {
  if (link.provider !== 'dots' && link.provider !== 'muse') return REPLY_MINUTES
  if (link.provider === 'muse' && !link.schedule) return 2 * MUSE_EVERY_MINUTES + REPLY_MINUTES

  const { from, to, timeZone } = link.schedule ?? DEFAULT_DOTS_HOURS
  const visits = parseUtcCron(`0 ${String(from)}-${String(to)} * * *`, now, timeZone)

  visits.next()
  const second = visits.next().toDate()

  return Math.ceil((second.getTime() - now.getTime()) / 60_000) + REPLY_MINUTES
}

/** A delayed reply remains valid until expiry, including while a retry is available. */
export function canFetch(turn: Turn, now: Date) {
  if (turn.expiresAt <= now) return false

  return (
    turn.state === 'pending' ||
    (turn.state === 'claimed' && turn.claimUntil !== undefined && turn.claimUntil <= now)
  )
}

/** Grant time from pickup, even if the original queue deadline was about to pass. */
export function checkout(link: Link, turn: Turn, now: Date) {
  const first = turn.state === 'pending'
  const minutes = first ? turnMinutes(link, now) : REPLY_MINUTES
  const expiresAt = turn.consultation ? turn.expiresAt : new Date(now.getTime() + minutes * 60_000)

  return {
    $set: {
      'turns.$[target].state': 'claimed' as const,
      'turns.$[target].expiresAt': expiresAt,
      'turns.$[target].attempt': first ? (1 as const) : (2 as const),
      ...(first && { 'turns.$[target].claimUntil': new Date(now.getTime() + 10 * 60_000) }),
    },
    ...(!first && { $unset: { 'turns.$[target].claimUntil': '' as const } }),
  }
}
