import type {
  GOOGLE_PROVIDERS,
  MICROSOFT_PROVIDERS,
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

type MicrosoftProvider = (typeof MICROSOFT_PROVIDERS)[number]
type NativeKey =
  | AddIntegrationKey
  | GoogleProvider
  | MicrosoftProvider
  | OfficialMcpId
  | 'calendly'
  | 'confluence'
  | 'todoist'

/**
 * Catalog services whose native card is not on every server: the catalog one gives way only while
 * that card is offered.
 */
const WHEN_OFFERED: Record<string, NativeKey> = {
  canva: 'canva',
  basecamp: 'basecamp',
  better_stack: 'betterstack',
  bitbucket: 'bitbucket',
  cal: 'cal',
  calendly: 'calendly',
  confluence: 'confluence',
  googlesheets: 'googlesheets',
  grafana: 'grafana',
  higgsfield: 'higgsfield',
  junglescout: 'junglescout',
  linode: 'linode',
  mailchimp: 'mailchimp',
  monday: 'monday',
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

/** Catalog services that also connect as the member's personal Microsoft account. */
const MICROSOFT: Record<string, MicrosoftProvider> = {
  outlook: 'outlook',
  one_drive: 'onedrive',
  microsoft_teams: 'microsoft-teams',
}

/**
 * Catalog services the Connectors grid already has a card for. Each one is listed once, as the
 * native card; the catalog section covers the rest. A pair goes here only when both reach the same
 * product, never for a similar name.
 */
const NATIVE: Record<string, NativeKey> = { ...ALWAYS, ...WHEN_OFFERED, ...MICROSOFT }

/**
 * Services whose official connector and Mexerica Plugins each do something the other does not: the
 * one card's page offers both. On the other official pages Plugins only keeps its own accounts.
 */
const BOTH_WAYS: ReadonlySet<string> = new Set([
  'basecamp',
  'bitbucket',
  'cal',
  'googlesheets',
  'mailchimp',
  'monday',
])

export const offersBothWays = (slug: string) => BOTH_WAYS.has(slug)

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

const PERSONAL_SLUGS = new Map<string, string>([
  ...Object.entries(GOOGLE_SLUGS),
  ...Object.entries(MICROSOFT).map(([slug, provider]) => [provider, slug] as const),
])

/** The catalog slug of a personal account's service; null when the catalog does not reach it. */
export const personalSlugOf = (provider: PersonalCredentialProvider) =>
  PERSONAL_SLUGS.get(provider) ?? null
