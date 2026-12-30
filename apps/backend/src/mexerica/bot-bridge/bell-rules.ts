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
  attemptedAt?: Date
  /** Rings sent for the messages waiting now; reset by a new message after Grok came. */
  attempts?: number
  lastAttemptIds?: string[]
  /** Grok was rung every time and still did not come. */
  missedAt?: Date
  /** Why the last ring was not accepted, in a word. */
  failed?: 'rejected' | 'unreachable'
  /** The latest failure was a test that carried no queued requests. */
  testOnlyFailure?: true
  /** The person asked for a test ring. */
  test?: true
  testResult?: {
    id: string
    status: 'scheduled' | 'accepted' | 'rejected' | 'unreachable'
    scheduledAt: Date
    completedAt?: Date
  }
  hour?: { start: Date; count: number }
}

export const BELL_HOSTS = ['grok.com', 'x.ai'] as const
const AUTOMATION_ORIGIN = 'https://api2.cursor.sh'
const AUTOMATION_PATH =
  /^\/automations\/webhook\/[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$/u

/**
 * Minutes after each ring before checking whether Grok came. They add up to less than the half hour
 * a message waits, so "rung and did not come" is said while the message still waits.
 */
export const RING_CHECKS = [3, 8, 15] as const
/** A burst of messages rings once: rings are at least this far apart. */
export const RING_GAP_MS = 60_000
/** Rings per connection per hour, well under Grok's 200 runs per routine. */
export const RINGS_PER_HOUR = 20

/** The address, if it is a Grok routine webhook: https, no login, port or fragment. */
export function bellUrl(raw: string): string | undefined {
  const trimmed = raw.trim()
  const url = URL.parse(trimmed)

  if (
    !url ||
    raw.length > 2048 ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    url.hash
  )
    return undefined

  if (url.origin === AUTOMATION_ORIGIN) {
    const authority = trimmed.slice(0, AUTOMATION_ORIGIN.length).toLowerCase()
    const path = trimmed.slice(AUTOMATION_ORIGIN.length)

    return authority === AUTOMATION_ORIGIN && AUTOMATION_PATH.test(path) ? url.href : undefined
  }

  return BELL_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))
    ? url.href
    : undefined
}

/** Grok's key, alone or as the whole "Authorization: Bearer …" line it offers to copy. */
export function bellKey(raw: string): string | undefined {
  if (raw.length > 600) return undefined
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
  const test = bell.testResult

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
    ...(bell.failed && bell.testOnlyFailure ? { testOnlyFailure: true as const } : {}),
    ...(test && {
      test: {
        status: test.status,
        scheduledAt: test.scheduledAt.toISOString(),
        ...(test.completedAt && { completedAt: test.completedAt.toISOString() }),
      },
    }),
  }
}

/** What to do with a bell whose time came, based on the requests still waiting. */
export function nextStep(bell: Bell, waitingIds: readonly string[], now: Date) {
  const hour = bell.hour && now.getTime() - bell.hour.start.getTime() < 3_600_000 ? bell.hour : null

  if (!bell.test && !waitingIds.length) return 'settle' as const
  if (hour && hour.count >= RINGS_PER_HOUR) return 'later' as const
  const previous = bell.lastAttemptIds

  if (previous && waitingIds.length && waitingIds.every((id) => !previous.includes(id)))
    return 'again' as const
  if (!bell.test && (bell.attempts ?? 0) >= RING_CHECKS.length) return 'missed' as const

  return 'ring' as const
}
