import { locale, t } from '../../i18n/index.ts'

import { categoryOf } from './catalog-categories.ts'

import type { PluginCategoryId } from './catalog-categories.ts'
import type { CatalogAuthState, CatalogService, queryCatalogCards } from './contract.ts'

export function authLabel(state: CatalogAuthState) {
  if (state === 'composio_managed') return t('Connects with sign-in')
  if (state === 'personal_key') return t('Connects with your key')

  return t('Needs setup')
}

/** Our own words for the services people look for most; the catalog's text is English only. */
const ownWords = (): Record<string, string> => ({
  gmail: t('Read, draft and send your mail.'),
  googlecalendar: t('Check your schedule and set up events.'),
  googledrive: t('Find, read and save your own files.'),
  googlesheets: t('Spreadsheets in the cloud.'),
  googledocs: t('Documents in the cloud.'),
  googleslides: t('Presentations in the cloud.'),
  googlemeet: t('Video meetings.'),
  zoom: t('Video meetings.'),
  outlook: t('Email and calendar from Microsoft.'),
  microsoft_teams: t('Chat and meetings from Microsoft.'),
  dropbox: t('Files and folders in the cloud.'),
  one_drive: t('Files and folders in the cloud.'),
  box: t('Files and folders in the cloud.'),
  hubspot: t('Contacts, deals and marketing.'),
  salesforce: t('Customers and sales pipeline.'),
  pipedrive: t('Customers and sales pipeline.'),
  airtable: t('Tables and simple databases.'),
  clickup: t('Tasks and projects.'),
  monday: t('Tasks and projects.'),
  todoist: t('Tasks and projects.'),
  calendly: t('Scheduling links and meetings.'),
  youtube: t('Videos and channels.'),
  instagram: t('Photos, videos and stories.'),
  facebook: t('Pages, posts and comments.'),
  linkedin: t('Professional profile and posts.'),
  twitter: t('Posts and replies.'),
  threads: t('Posts and replies.'),
  tiktok: t('Short videos and creator stats.'),
  pinterest: t('Pins and boards.'),
  reddit: t('Communities, posts and comments.'),
  metaads: t('Ad campaigns on Facebook and Instagram.'),
  rafflys: t('Giveaways and contests on social networks.'),
  toneden: t('Ads and smart links for musicians.'),
  typefully: t('Write and schedule social posts.'),
  discord: t('Servers, channels and messages.'),
  slack: t('Team chat, channels and messages.'),
  mailchimp: t('Email campaigns and audiences.'),
  sendgrid: t('Email sending and delivery.'),
  intercom: t('Customer support and tickets.'),
  zendesk: t('Customer support and tickets.'),
  freshdesk: t('Customer support and tickets.'),
  quickbooks: t('Accounting, invoices and expenses.'),
  xero: t('Accounting, invoices and expenses.'),
  typeform: t('Forms and survey answers.'),
  jotform: t('Forms and survey answers.'),
  supabase: t('Databases and app backend.'),
  google_maps: t('Maps, places and routes.'),
  elevenlabs: t('Voices and speech from text.'),
  heygen: t('AI videos with avatars.'),
  linear: t('Tasks and projects.'),
  jira: t('Tasks and projects.'),
  asana: t('Tasks and projects.'),
  trello: t('Tasks and projects.'),
  googletasks: t('Tasks and projects.'),
  productboard: t('Tasks and projects.'),
  attio: t('Customers and sales pipeline.'),
  zoho: t('Customers and sales pipeline.'),
  gitlab: t('Code and repositories.'),
  excel: t('Spreadsheets in the cloud.'),
  onenote: t('Notes and documents.'),
  figma: t('Designs and images.'),
  tavily: t('Web search and data.'),
  shopify: t('Online store, orders and products.'),
  stripe: t('Payments and customers.'),
  whatsapp: t('Messages with customers.'),
  telegram: t('Messages with customers.'),
  notion: t('Notes and documents.'),
  canva: t('Designs and images.'),
})

/** What a category's services are for, the same words as on iOS and Android. */
function categoryLine(category: PluginCategoryId | null): string {
  switch (category) {
    case 'messaging':
      return t('Messages and email.')
    case 'project-management':
      return t('Tasks and projects.')
    case 'document':
      return t('Files and documents.')
    case 'design':
      return t('Designs and images.')
    case 'meetings':
      return t('Meetings and calendar.')
    case 'sales':
      return t('Customers and sales.')
    case 'research':
      return t('Web search and data.')
    case 'social':
      return t('Social networks and posts.')
    case 'media':
      return t('Video, audio and music.')
    case 'maps':
      return t('Maps, places and weather.')
    case 'finance':
      return t('Payments and accounting.')
    case 'ai':
      return t('AI models and tools.')
    case 'source-control':
      return t('Code and repositories.')
    case 'infrastructure':
      return t('Cloud services.')
    case 'observability':
      return t('Errors and metrics.')
    case 'databases':
      return t('Data and databases.')
    case 'networking':
    case 'compliance':
    case 'custom':
    case 'yours':
    case null:
      return t('One more service your Bots can use.')
  }
}

let words: Record<string, string> | undefined

function describe(slug: string): string | null {
  words ??= ownWords()

  return Object.hasOwn(words, slug) ? words[slug] : null
}

/**
 * The line under a catalog service's name, always in the app's language: our own words when we
 * have them; else, in English only, the service's own description from the catalog; else what its
 * category is for, so no card is left without a line.
 */
export function catalogServiceText(
  service: Pick<CatalogService, 'slug' | 'authState'> & {
    description?: string
    category?: string
  },
  language: string = locale,
): string {
  return (
    describe(service.slug) ??
    ((language === 'en' && service.description?.trim()) || null) ??
    (service.authState === 'needs_setup' ? authLabel(service.authState) : null) ??
    categoryLine(categoryOf(service.slug, service.category))
  )
}

export type QueryCardId = (typeof queryCatalogCards)[number]['id']

export function queryCardDetail(id: QueryCardId) {
  switch (id) {
    case 'sentry':
      return t('Read information from one confirmed Sentry project.')
    case 'posthog':
      return t('Read insights from one confirmed PostHog project.')
    case 'brave_search':
      return t('Search the public web. Does not generate answers or change data.')
    case 'context7':
      return t('Find a library and read its documentation.')
    case 'firecrawl':
      return t('Search the public web or extract one public HTTPS page as Markdown.')
  }
}
