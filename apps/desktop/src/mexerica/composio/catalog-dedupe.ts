import type {
  GOOGLE_PROVIDERS,
  PersonalCredentialProvider,
} from '../../types/personal-credentials.ts'
import type { AddIntegrationKey } from '../../views/addIntegrationCatalog'

type GoogleProvider = (typeof GOOGLE_PROVIDERS)[number]

/** The catalog slug of each Google service the member can also connect directly. */
export const GOOGLE_SLUGS: Record<GoogleProvider, string> = {
  gmail: 'gmail',
  'google-calendar': 'googlecalendar',
  'google-drive': 'googledrive',
}

/**
 * Catalog services the Connectors grid already has a card for. Each one is listed once, as the
 * native card; the catalog section covers the rest.
 */
const NATIVE: Record<string, AddIntegrationKey | GoogleProvider> = {
  asana: 'asana',
  cloudflare: 'cloudflare',
  discord: 'discord',
  discordbot: 'discord',
  figma: 'figma',
  github: 'github',
  gitlab: 'gitlab',
  jira: 'jira',
  linear: 'linear',
  notion: 'notion',
  resend: 'resend',
  slack: 'slack',
  slackbot: 'slack',
  supabase: 'supabase',
  trello: 'trello',
  vercel: 'vercel',
  gmail: 'gmail',
  googlecalendar: 'google-calendar',
  googledrive: 'google-drive',
}

/** The native card of a catalog service; null when it has none, or the card is hidden (`notReady`). */
export function nativeKeyOf(
  slug: string,
  notReady: ReadonlySet<string> = new Set(),
): AddIntegrationKey | GoogleProvider | null {
  return Object.hasOwn(NATIVE, slug) && !notReady.has(NATIVE[slug]) ? NATIVE[slug] : null
}

/** Every catalog slug a native card stands for, but the hidden ones (`notReady`). */
export const nativeSlugs = (notReady: ReadonlySet<string> = new Set()) =>
  Object.keys(NATIVE).filter((slug) => nativeKeyOf(slug, notReady))

export function googleSlugOf(provider: PersonalCredentialProvider): string | null {
  return Object.hasOwn(GOOGLE_SLUGS, provider) ? GOOGLE_SLUGS[provider as GoogleProvider] : null
}
