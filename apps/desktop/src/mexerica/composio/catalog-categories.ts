import { t } from '../../i18n/index.ts'

import type { ConnectorCategoryId } from '../../lib/connectorCategories.ts'

type ExtraCategoryId = 'meetings' | 'sales' | 'research'
export type PluginCategoryId = ConnectorCategoryId | ExtraCategoryId

/** Categories the native grid has no place for, each shown right after a native one. */
const EXTRA_CATEGORIES: { id: ExtraCategoryId; title: string; after: ConnectorCategoryId }[] = [
  { id: 'meetings', title: t('Meetings & scheduling'), after: 'project-management' },
  { id: 'sales', title: t('Sales & CRM'), after: 'document' },
  { id: 'research', title: t('Search & data'), after: 'design' },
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
}

export function categoryOf(slug: string): PluginCategoryId | null {
  return Object.hasOwn(CATEGORY_OF, slug) ? CATEGORY_OF[slug] : null
}

const categoryLines = (): Partial<Record<PluginCategoryId, string>> => ({
  messaging: t('Messages and email.'),
  'project-management': t('Tasks and projects.'),
  document: t('Files and documents.'),
  design: t('Designs and images.'),
  meetings: t('Meetings and calendar.'),
  sales: t('Customers and sales.'),
  research: t('Web search and data.'),
  'source-control': t('Code and repositories.'),
  infrastructure: t('Cloud services.'),
  observability: t('Errors and metrics.'),
  databases: t('Data and databases.'),
})

/** A short line for a card we have no words of our own for. */
export function categoryText(id: PluginCategoryId | null): string | null {
  return (id && categoryLines()[id]) ?? null
}

/** The grid's categories in order, each of ours right after the native one it follows. */
export function categoryOrder(
  native: readonly { id: ConnectorCategoryId; title: string }[],
): { id: PluginCategoryId; title: string }[] {
  return native.flatMap(({ id, title }) => [
    { id, title },
    ...EXTRA_CATEGORIES.filter(({ after }) => after === id).map((extra) => ({
      id: extra.id,
      title: extra.title,
    })),
  ])
}
