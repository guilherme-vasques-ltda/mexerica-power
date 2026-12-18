import { t } from '../../i18n/index.ts'

import { categoryOf, categoryText } from './catalog-categories.ts'

import type { CatalogAuthState, CatalogService, queryCatalogCards } from './contract.ts'

export function authLabel(state: CatalogAuthState) {
  if (state === 'composio_managed') return t('Connects with sign-in')
  if (state === 'personal_key') return t('Connects with your key')

  return t('Needs setup')
}

/** Our own words for the services people look for most; the catalog's text is English only. */
function describe(slug: string): string | null {
  switch (slug) {
    case 'gmail':
      return t('Read, draft and send your mail.')
    case 'googlecalendar':
      return t('Check your schedule and set up events.')
    case 'googledrive':
      return t('Find, read and save your own files.')
    case 'googlesheets':
      return t('Spreadsheets in the cloud.')
    case 'googledocs':
      return t('Documents in the cloud.')
    case 'googleslides':
      return t('Presentations in the cloud.')
    case 'googlemeet':
    case 'zoom':
      return t('Video meetings.')
    case 'outlook':
      return t('Email and calendar from Microsoft.')
    case 'microsoft_teams':
      return t('Chat and meetings from Microsoft.')
    case 'dropbox':
    case 'one_drive':
    case 'box':
      return t('Files and folders in the cloud.')
    case 'hubspot':
      return t('Contacts, deals and marketing.')
    case 'salesforce':
    case 'pipedrive':
      return t('Customers and sales pipeline.')
    case 'airtable':
      return t('Tables and simple databases.')
    case 'clickup':
    case 'monday':
    case 'todoist':
      return t('Tasks and projects.')
    case 'calendly':
      return t('Scheduling links and meetings.')
    case 'youtube':
      return t('Videos and channels.')
    case 'instagram':
      return t('Photos, videos and stories.')
    case 'facebook':
      return t('Pages, posts and comments.')
    case 'linkedin':
      return t('Professional profile and posts.')
    case 'twitter':
    case 'threads':
      return t('Posts and replies.')
    case 'tiktok':
      return t('Short videos and creator stats.')
    case 'pinterest':
      return t('Pins and boards.')
    case 'reddit':
      return t('Communities, posts and comments.')
    case 'shopify':
      return t('Online store, orders and products.')
    case 'stripe':
      return t('Payments and customers.')
    case 'whatsapp':
    case 'telegram':
      return t('Messages with customers.')
    case 'notion':
      return t('Notes and documents.')
    case 'canva':
      return t('Designs and images.')
    default:
      return null
  }
}

/**
 * The line under a catalog service's name: our own words when we have them, in the app's
 * language; else the service's own description from the catalog; else a short line for its
 * category; else nothing.
 */
export function catalogServiceText(
  service: Pick<CatalogService, 'slug' | 'authState' | 'category'> & { description?: string },
): string {
  return (
    describe(service.slug) ??
    (service.description?.trim() || null) ??
    categoryText(categoryOf(service.slug, service.category)) ??
    (service.authState === 'needs_setup' ? authLabel(service.authState) : '')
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
