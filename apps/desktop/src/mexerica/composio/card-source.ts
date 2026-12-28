// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isGoogle, MICROSOFT_PROVIDERS } from '../../types/personal-credentials.ts'
import { canConfigureDirectGoogle } from '../google-direct-oauth.ts'

import type { PersonalCredentialProvider } from '../../types/personal-credentials'
import type { TeamGoogleClient } from '../../types/team'

/** Where a connector's sign-in really goes; null for a server the person added by address. */
export type CardSource = 'native' | 'plugins' | null

/** What the origin filter keeps: every card, or the ones of one source. */
export type CardOrigin = 'all' | 'native' | 'plugins'

export const fromOrigin = (source: CardSource, origin: CardOrigin) =>
  origin === 'all' || source === origin

/**
 * Connectors with a card of their own whose sign-in still runs through Mexerica Plugins: the ones
 * the server opens with a `…ConnectLink`.
 */
export const THROUGH_PLUGINS: ReadonlySet<string> = new Set([
  'canva',
  'figma',
  'supabase',
  'trello',
  'vercel',
])

export function cardSource(key: string, installed: readonly { provider: string }[]): CardSource {
  if (installed.some(({ provider }) => provider === 'mcp')) return null

  return THROUGH_PLUGINS.has(key) ? 'plugins' : 'native'
}

/**
 * A Google account connects directly only with the team's own OAuth client, and through Mexerica
 * Plugins otherwise; no mark while the server has not said which.
 */
export function googleSource(client: TeamGoogleClient | null | undefined): CardSource {
  if (!client) return null

  return canConfigureDirectGoogle(client) && client.clientId ? 'native' : 'plugins'
}

/** Microsoft accounts connect only through Mexerica Plugins; GitHub and Linear never do. */
export function personalSource(
  provider: PersonalCredentialProvider,
  googleClient: TeamGoogleClient | null | undefined,
): CardSource {
  if (isGoogle(provider)) return googleSource(googleClient)

  return (MICROSOFT_PROVIDERS as readonly string[]).includes(provider) ? 'plugins' : 'native'
}
