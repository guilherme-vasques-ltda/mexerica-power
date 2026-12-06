import { useSyncExternalStore } from 'react'

/**
 * Native connectors that need the server to be prepared first (an app, an OAuth client). A server
 * that is not prepared answers `<service>_not_configured`; the card for it must not offer a
 * connection that cannot finish. Mexerica Plugins covers the same services meanwhile.
 */
const NOT_CONFIGURED_CODES: Readonly<Record<string, string>> = {
  github_app_not_configured: 'github',
  gitlab_oauth_not_configured: 'gitlab',
  linear_oauth_not_configured: 'linear',
  jira_oauth_not_configured: 'jira',
  asana_oauth_not_configured: 'asana',
  sentry_oauth_not_configured: 'sentry',
  cloudflare_oauth_not_configured: 'cloudflare',
  slack_not_configured: 'slack',
  slack_oauth_not_configured: 'slack',
  discord_not_configured: 'discord',
  figma_not_configured: 'figma',
  supabase_not_configured: 'supabase',
  trello_not_configured: 'trello',
  vercel_not_configured: 'vercel',
}

/** Services this deployment cannot connect natively today. Empty the list to offer them again. */
export const NATIVE_NOT_READY_DEFAULT: readonly string[] = ['github']

const STORAGE_KEY = 'mexerica.native-not-ready'
const LEARNED_FOR_MS = 60 * 60 * 1000

type Learned = Record<string, number>

const listeners = new Set<() => void>()
let snapshot: ReadonlySet<string> | null = null

export const isNotConfiguredCode = (code: string | undefined): boolean =>
  code?.endsWith('_not_configured') === true

/** What the server answered to a check made before any attempt: true ready, false not prepared. */
const probed = new Map<string, boolean>()

function readLearned(now: number): Learned {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Learned

    return Object.fromEntries(
      Object.entries(stored).filter(
        ([, at]) => typeof at === 'number' && now - at < LEARNED_FOR_MS,
      ),
    )
  } catch {
    return {}
  }
}

const probedNotReady = () => [...probed].filter(([, ready]) => !ready).map(([key]) => key)

export function nativeNotReady(): ReadonlySet<string> {
  snapshot ??= new Set(
    [
      ...NATIVE_NOT_READY_DEFAULT,
      ...Object.keys(readLearned(Date.now())),
      ...probedNotReady(),
    ].filter((key) => probed.get(key) !== true),
  )

  return snapshot
}

/** A connect attempt failed: when the server says it is not prepared, the card goes away. */
export function noteNativeNotReady(code: string | undefined, now = Date.now()): void {
  const key =
    code !== undefined && Object.hasOwn(NOT_CONFIGURED_CODES, code)
      ? NOT_CONFIGURED_CODES[code]
      : null

  if (!key || nativeNotReady().has(key)) return
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...readLearned(now), [key]: now }))
  } catch {
    // The card still goes away for this session.
  }
  snapshot = new Set([...nativeNotReady(), key])
  for (const listener of listeners) listener()
}

/** The server answered a readiness check for a service: its card follows the answer. */
export function noteNativeProbe(key: string, ready: boolean): void {
  if (probed.get(key) === ready) return
  probed.set(key, ready)
  snapshot = null
  for (const listener of listeners) listener()
}

export function resetNativeReadiness(): void {
  snapshot = null
  probed.clear()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

/** The services to hide: not prepared on the server, and with no connection to manage. */
export const hiddenNatives = (
  notReady: ReadonlySet<string>,
  installed: ReadonlySet<string>,
): ReadonlySet<string> => new Set([...notReady].filter((key) => !installed.has(key)))

/** The services the server cannot connect; re-renders when it answers so for one more. */
export const useNativeNotReady = () =>
  useSyncExternalStore(subscribe, nativeNotReady, nativeNotReady)
