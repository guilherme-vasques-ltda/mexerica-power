import type { Link } from './store'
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

/** What to do with a bell whose time came, given whether Grok came since the last ring. */
export function nextStep(bell: Bell, waiting: number, seenAt: Date | undefined, now: Date) {
  const hour = bell.hour && now.getTime() - bell.hour.start.getTime() < 3_600_000 ? bell.hour : null

  if (!bell.test && !waiting) return 'settle' as const
  if (hour && hour.count >= RINGS_PER_HOUR) return 'later' as const
  // Grok came after the last ring and a message still waits: a newer one, so start over.
  if (bell.notifiedAt && seenAt && seenAt >= bell.notifiedAt) return 'again' as const
  if (!bell.test && (bell.attempts ?? 0) >= RING_CHECKS.length) return 'missed' as const

  return 'ring' as const
}
