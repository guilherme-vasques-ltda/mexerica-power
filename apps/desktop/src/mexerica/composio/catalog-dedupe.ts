import type {
  GOOGLE_PROVIDERS,
  PersonalCredentialProvider,
} from '../../types/personal-credentials.ts'
import type { OfficialMcpId } from '../../../shared/mexerica/official-mcp.ts'
import type { AddIntegrationKey } from '../../views/addIntegrationCatalog'

type GoogleProvider = (typeof GOOGLE_PROVIDERS)[number]

/** The catalog slug of each Google service the member can also connect directly. */
export const GOOGLE_SLUGS: Record<GoogleProvider, string> = {
  gmail: 'gmail',
  'google-calendar': 'googlecalendar',
  'google-drive': 'googledrive',
}

type NativeKey =
  AddIntegrationKey | GoogleProvider | OfficialMcpId | 'calendly' | 'confluence' | 'todoist'

/**
 * Catalog services whose native card is not on every server: the catalog one gives way only while
 * that card is offered.
 */
const WHEN_OFFERED: Record<string, NativeKey> = {
  canva: 'canva',
  better_stack: 'betterstack',
  calendly: 'calendly',
  confluence: 'confluence',
  googlesheets: 'googlesheets',
  grafana: 'grafana',
  higgsfield: 'higgsfield',
  junglescout: 'junglescout',
  linode: 'linode',
  tailscale: 'tailscale',
  todoist: 'todoist',
}

/** Catalog services with a native card of their own, which also lends them its logo. */
const ALWAYS: Record<string, AddIntegrationKey | GoogleProvider> = {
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

/**
 * Catalog services the Connectors grid already has a card for. Each one is listed once, as the
 * native card; the catalog section covers the rest. A pair goes here only when both reach the same
 * product, never for a similar name.
 */
const NATIVE: Record<string, NativeKey> = { ...ALWAYS, ...WHEN_OFFERED }

/**
 * Native cards whose sign-in runs through Mexerica Plugins and that an official connector of the
 * same product replaces. A pair goes here only when both reach the same service.
 */
const OVER_PLUGINS: ReadonlySet<string> = new Set(['trello'])

/** The native cards whose official connector the server offers now. */
export const replacedByOfficial = (official: readonly { id: string; available: boolean }[]) =>
  new Set<string>(
    official.filter(({ id, available }) => available && OVER_PLUGINS.has(id)).map(({ id }) => id),
  )

/** The native logo a catalog service takes; null to keep the catalog's own. */
export const nativeLogoOf = (slug: string) => (Object.hasOwn(ALWAYS, slug) ? ALWAYS[slug] : null)

/** The native card of a catalog service; null when it has none, or the card is hidden (`notReady`). */
export function nativeKeyOf(
  slug: string,
  notReady: ReadonlySet<string> = new Set(),
): NativeKey | null {
  return Object.hasOwn(NATIVE, slug) && !notReady.has(NATIVE[slug]) ? NATIVE[slug] : null
}

/** Every catalog slug a native card stands for, but the hidden ones (`notReady`). */
export const nativeSlugs = (notReady: ReadonlySet<string> = new Set()) =>
  Object.keys(NATIVE).filter((slug) => nativeKeyOf(slug, notReady))

/** The natives of `WHEN_OFFERED` with no card right now, to leave their catalog card in place. */
export const nativesNotOffered = (offered: ReadonlySet<string>) =>
  Object.values(WHEN_OFFERED).filter((key) => !offered.has(key))

export function googleSlugOf(provider: PersonalCredentialProvider): string | null {
  return Object.hasOwn(GOOGLE_SLUGS, provider) ? GOOGLE_SLUGS[provider as GoogleProvider] : null
}
