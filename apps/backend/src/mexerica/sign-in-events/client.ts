// Which app and system a sign-in or a session came from, as short fixed words. Both headers are
// whatever the caller sent, so none of their text is kept or shown.

export const SIGN_IN_APPS = ['desktop', 'ios', 'android', 'cli', 'web', 'unknown'] as const
export type SignInApp = (typeof SIGN_IN_APPS)[number]

export type SignInSystem = 'mac' | 'windows' | 'linux' | 'iphone' | 'ipad' | 'ios' | 'android'

const APPS = new Map<string, SignInApp>([
  ['nuphos-desktop', 'desktop'],
  ['nuphos-ios', 'ios'],
  ['nuphos-android', 'android'],
  ['nuphos-cli', 'cli'],
])
const SYSTEMS: [RegExp, SignInSystem][] = [
  [/iPad/, 'ipad'],
  [/iPhone/, 'iphone'],
  [/Android/, 'android'],
  [/Macintosh|Mac OS X/, 'mac'],
  [/Windows/, 'windows'],
  [/Linux|X11/, 'linux'],
]

export function signInClient(source: { client?: string; userAgent?: string }): {
  app: SignInApp
  /** Null when what the app sent does not say. */
  system: SignInSystem | null
} {
  const ua = source.userAgent ?? ''
  const known = APPS.get(source.client?.split('/')[0]?.trim() ?? '')
  const app = known ?? (ua.startsWith('Mozilla/') ? 'web' : 'unknown')
  const seen = SYSTEMS.find(([pattern]) => pattern.test(ua))?.[1] ?? null

  // The iPhone and iPad app does not say which of the two it runs on.
  if (app === 'ios') return { app, system: seen === 'ipad' || seen === 'iphone' ? seen : 'ios' }
  if (app === 'android') return { app, system: 'android' }

  return { app, system: seen }
}
