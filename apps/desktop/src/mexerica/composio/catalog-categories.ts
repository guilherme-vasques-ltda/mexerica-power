import { t } from '../../i18n/index.ts'

import type { ConnectorCategoryId } from '../../lib/connectorCategories.ts'

type ExtraCategoryId =
  'meetings' | 'sales' | 'research' | 'social' | 'media' | 'maps' | 'finance' | 'ai' | 'yours'
export type PluginCategoryId = ConnectorCategoryId | ExtraCategoryId

/** Categories the native grid has no place for, each shown right after a native one. */
const EXTRA_CATEGORIES: { id: ExtraCategoryId; title: string; after: ConnectorCategoryId }[] = [
  { id: 'social', title: t('Social media'), after: 'messaging' },
  { id: 'meetings', title: t('Meetings & scheduling'), after: 'project-management' },
  { id: 'sales', title: t('Sales & CRM'), after: 'document' },
  { id: 'finance', title: t('Finance'), after: 'document' },
  { id: 'research', title: t('Search & data'), after: 'design' },
  { id: 'media', title: t('Video & media'), after: 'design' },
  { id: 'maps', title: t('Maps & places'), after: 'design' },
  { id: 'ai', title: t('AI & tools'), after: 'design' },
]

/** Where each catalog service sits in the Connectors grid; the rest go to "More services". */
const CATEGORY_OF: Record<string, PluginCategoryId> = {
  outlook: 'messaging',
  microsoft_teams: 'messaging',
  whatsapp: 'messaging',
  telegram: 'messaging',
  intercom: 'messaging',
  zendesk: 'messaging',
  clickup: 'project-management',
  monday: 'project-management',
  todoist: 'project-management',
  basecamp: 'project-management',
  wrike: 'project-management',
  googlesheets: 'document',
  googledocs: 'document',
  googleslides: 'document',
  dropbox: 'document',
  one_drive: 'document',
  box: 'document',
  airtable: 'document',
  confluence: 'document',
  evernote: 'document',
  coda: 'document',
  canva: 'design',
  miro: 'design',
  zoom: 'meetings',
  calendly: 'meetings',
  googlemeet: 'meetings',
  cal: 'meetings',
  hubspot: 'sales',
  salesforce: 'sales',
  pipedrive: 'sales',
  stripe: 'sales',
  shopify: 'sales',
  mailchimp: 'sales',
  brave_search: 'research',
  context7: 'research',
  firecrawl: 'research',
  exa: 'research',
  bitbucket: 'source-control',
  github: 'source-control',
  datadog: 'observability',
  facebook: 'social',
  instagram: 'social',
  linkedin: 'social',
  pinterest: 'social',
  reddit: 'social',
  snapchat: 'social',
  threads: 'social',
  tiktok: 'social',
  twitter: 'social',
  youtube: 'social',
}

const SERVER_CATEGORIES: ReadonlySet<string> = new Set<PluginCategoryId>([
  'messaging',
  'project-management',
  'document',
  'design',
  'source-control',
  'infrastructure',
  'observability',
  'databases',
  'meetings',
  'sales',
  'research',
  'social',
  'media',
  'maps',
  'finance',
  'ai',
  'yours',
])

/** The category the server filed a service under, when it is one this app has a place for. */
export function serverCategory(value: unknown): PluginCategoryId | null {
  return typeof value === 'string' && SERVER_CATEGORIES.has(value)
    ? (value as PluginCategoryId)
    : null
}

/** Where a service sits: the server's filing when it is one of ours, else this table for a server that sends none. */
export function categoryOf(slug: string, server?: unknown): PluginCategoryId | null {
  return serverCategory(server) ?? (Object.hasOwn(CATEGORY_OF, slug) ? CATEGORY_OF[slug] : null)
}

const categoryLines = (): Partial<Record<PluginCategoryId, string>> => ({
  messaging: t('Messages and email.'),
  'project-management': t('Tasks and projects.'),
  document: t('Files and documents.'),
  design: t('Designs and images.'),
  meetings: t('Meetings and calendar.'),
  sales: t('Customers and sales.'),
  research: t('Web search and data.'),
  social: t('Social networks and posts.'),
  media: t('Video, audio and music.'),
  maps: t('Maps, places and weather.'),
  finance: t('Payments and accounting.'),
  ai: t('AI models and tools.'),
  yours: t('A plugin of your own.'),
  'source-control': t('Code and repositories.'),
  infrastructure: t('Cloud services.'),
  observability: t('Errors and metrics.'),
  databases: t('Data and databases.'),
})

/** A short line for a card we have no words of our own for. */
export function categoryText(id: PluginCategoryId | null): string | null {
  return (id && categoryLines()[id]) ?? null
}

/**
 * The grid's categories in order: the project's own plugins first, then each native one with ours
 * right after the one it follows.
 */
export function categoryOrder(
  native: readonly { id: ConnectorCategoryId; title: string }[],
): { id: PluginCategoryId; title: string }[] {
  const own = { id: 'yours' as const, title: t('Your plugins') }

  return [
    own,
    ...native.flatMap(({ id, title }) => [
      { id, title },
      ...EXTRA_CATEGORIES.filter(({ after }) => after === id).map((extra) => ({
        id: extra.id,
        title: extra.title,
      })),
    ]),
  ]
}
