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
  googlesheets: t('Read and edit spreadsheets.'),
  googledocs: t('Create, read and edit documents.'),
  googleslides: t('Create and edit presentations.'),
  googlemeet: t('Create meetings and read their transcripts.'),
  zoom: t('Create meetings and read their transcripts.'),
  outlook: t('Read and send email and manage your calendar.'),
  microsoft_teams: t('Read and send messages in chats and channels.'),
  dropbox: t('Find, organize and share files.'),
  one_drive: t('Find, organize and share files.'),
  box: t('Find, organize and share files.'),
  hubspot: t('Find and update contacts, companies and deals.'),
  salesforce: t('Find and update customers, leads and opportunities.'),
  pipedrive: t('Find and update contacts, companies and deals.'),
  airtable: t('Find, create and update records in your bases.'),
  clickup: t('Create and update tasks and projects.'),
  monday: t('Create and update items on your boards.'),
  todoist: t('Create and complete tasks in your lists.'),
  calendly: t('Check availability and manage bookings.'),
  youtube: t('Upload videos and manage comments on your channel.'),
  instagram: t('Publish posts and reply to comments.'),
  facebook: t('Publish on your Page and reply to comments.'),
  linkedin: t('Publish posts and share links on your profile.'),
  twitter: t('Posts and replies.'),
  threads: t('Posts and replies.'),
  tiktok: t('Publish videos and see your account numbers.'),
  pinterest: t('Create pins and boards and see their results.'),
  reddit: t('Search communities, post and comment.'),
  metaads: t('Create and track ad campaigns.'),
  rafflys: t('Giveaways and contests on social networks.'),
  toneden: t('Ads and smart links for musicians.'),
  typefully: t('Write and schedule social posts.'),
  discord: t('Servers, channels and messages.'),
  slack: t('Team chat, channels and messages.'),
  mailchimp: t('Create email campaigns and manage contacts.'),
  sendgrid: t('Email sending and delivery.'),
  intercom: t('Read and reply to customer conversations.'),
  zendesk: t('Find and update support tickets.'),
  freshdesk: t('Customer support and tickets.'),
  quickbooks: t('Create invoices and track expenses.'),
  xero: t('Accounting, invoices and expenses.'),
  typeform: t('Create forms and read the answers.'),
  jotform: t('Forms and survey answers.'),
  supabase: t('Databases and app backend.'),
  google_maps: t('Find places, routes and distances.'),
  elevenlabs: t('Voices and speech from text.'),
  heygen: t('AI videos with avatars.'),
  linear: t('Create and update tasks and projects.'),
  jira: t('Create and update tasks and projects.'),
  asana: t('Create and update tasks and projects.'),
  trello: t('Create and update items on your boards.'),
  googletasks: t('Create and complete tasks in your lists.'),
  productboard: t('Organize features, releases and feedback.'),
  attio: t('Find and update contacts, companies and deals.'),
  zoho: t('Find and update customers, leads and opportunities.'),
  gitlab: t('Review code and pull requests.'),
  excel: t('Read and edit spreadsheets.'),
  onenote: t('Create and organize notes in notebooks.'),
  figma: t('Designs and images.'),
  tavily: t('Web search and data.'),
  shopify: t('Online store, orders and products.'),
  stripe: t('See payments, customers and subscriptions.'),
  whatsapp: t('Send messages and templates to customers.'),
  telegram: t('Messages with customers.'),
  notion: t('Notes and documents.'),
  canva: t('Designs and images.'),
  aircall: t('Check calls, recordings and phone contacts.'),
  apaleo: t('Look up and update hotel properties and units.'),
  basecamp: t('Follow projects, messages and to-dos.'),
  bitbucket: t('Review code and pull requests.'),
  blackbaud: t('Look up donations and members.'),
  boldsign: t('Send documents to sign and track signatures.'),
  cal: t('Check availability and manage bookings.'),
  capsule_crm: t('Find and update contacts, companies and deals.'),
  confluence: t('Create, read and edit documents.'),
  contentful: t('Create and publish content for your site.'),
  crowdin: t('Follow translations and glossaries.'),
  dart: t('Create and update tasks and projects.'),
  daytona: t('Run code in isolated spaces.'),
  dialpad: t('Check calls, recordings and phone contacts.'),
  dub: t('Create short links and see their clicks.'),
  dynamics365: t('Find and update customers, leads and opportunities.'),
  eventbrite: t('Create events and manage tickets.'),
  exist: t('See patterns in your habits and routine.'),
  fathom: t('Read meeting summaries and transcripts.'),
  freeagent: t('See clients, projects and accounting entries.'),
  freshbooks: t('See clients, projects and accounting entries.'),
  gong: t('See sales calls and your team’s activity.'),
  googleads: t('Create and track ad campaigns.'),
  google_adsense: t('See ad revenue and reports for your site.'),
  google_analytics: t('See visits and audience reports for your site.'),
  googlebigquery: t('Query large sets of data.'),
  google_business_profile: t('Update your business details and reply to reviews.'),
  google_classroom: t('Manage classes, assignments and students.'),
  googlephotos: t('Find photos and organize albums.'),
  google_search_console: t('See how your site does in Google Search.'),
  googlesuper: t('Use Gmail, Calendar, Docs and other Google apps.'),
  gorgias: t('Find and update support tickets.'),
  greenhouse: t('Follow openings, candidates and interviews.'),
  gumroad: t('Manage products and see your sales.'),
  harvest: t('Log hours and see time reports.'),
  highlevel_location: t('Manage contacts, conversations and appointments.'),
  hugging_face: t('Find AI models and datasets.'),
  kit: t('Manage subscribers and create newsletters.'),
  linkhut: t('Save and find links.'),
  microsoft_365: t('Use Outlook, Teams, OneDrive and other Microsoft apps.'),
  microsoft_bookings: t('Check availability and manage bookings.'),
  microsoft_fabric: t('Manage workspaces and company data.'),
  microsoft_planner: t('Create and assign tasks in your plans.'),
  microsoft_power_bi: t('See and update reports and dashboards.'),
  microsoft_powerpoint: t('Create and edit presentations.'),
  microsoft_todo: t('Create and complete tasks in your lists.'),
  microsoft_word: t('Create, read and edit documents.'),
  miro: t('Create notes and organize boards with your team.'),
  moneybird: t('Create invoices and track expenses.'),
  mural: t('Create notes and organize boards with your team.'),
  notebook_lm: t('Create notebooks and audio summaries.'),
  omnisend: t('See contacts, campaigns and store orders.'),
  pagerduty: t('See incidents and who is on call.'),
  pinterest_ads: t('Create and track ad campaigns.'),
  prisma: t('Create databases and run queries.'),
  pushbullet: t('Send notifications and links to your devices.'),
  reddit_ads: t('Create and track ad campaigns.'),
  roam: t('Read and send messages in chats and channels.'),
  servicem8: t('Schedule field visits and manage clients.'),
  share_point: t('Find and update files, lists and sites.'),
  shippo: t('Create shipping labels and track packages.'),
  splitwise: t('Split bills and log shared expenses.'),
  square: t('See payments, customers and orders.'),
  stack_exchange: t('Search technical questions and answers.'),
  ticketmaster: t('Search events, venues and artists.'),
  ticktick: t('Create and complete tasks in your lists.'),
  tiktok_ads: t('Create and track ad campaigns.'),
  timely: t('Log hours and see time reports.'),
  twitch: t('Follow live streams and run polls on your channel.'),
  wakatime: t('See how much time you spend coding.'),
  webex: t('Create spaces and send messages to your team.'),
  wrike: t('Create and update tasks and projects.'),
  yandex: t('Look up places, public files and music.'),
  ynab: t('Track your budget, accounts and spending.'),
  zeplin: t('See design screens, notes and components.'),
  zoho_analytics: t('See and update reports and dashboards.'),
  zoho_bigin: t('Find and update contacts, companies and deals.'),
  zoho_billing: t('Manage subscriptions, invoices and payments.'),
  zoho_bookings: t('Check availability and manage bookings.'),
  zoho_books: t('Create invoices and track expenses.'),
  zoho_bugtracker: t('Log bugs and follow the fixes.'),
  zoho_campaigns: t('Create email campaigns and manage contacts.'),
  zoho_cliq: t('Read and send messages in chats and channels.'),
  zoho_creator: t('Read and update records in your apps.'),
  zoho_desk: t('Find and update support tickets.'),
  zoho_expense: t('Log expenses and prepare reports.'),
  zoho_forms: t('Read form answers and add new ones.'),
  zoho_inventory: t('Track stock, orders and deliveries.'),
  zoho_invoice: t('Create and send quotes and invoices.'),
  zoho_meeting: t('Schedule meetings and webinars.'),
  zoho_people: t('Track leave, attendance and employee records.'),
  zoho_projects: t('Create and update tasks and projects.'),
  zoho_recruit: t('Follow openings, candidates and interviews.'),
  zoho_salesiq: t('Read and reply to customer conversations.'),
  zoho_sheet: t('Read and edit spreadsheets.'),
  zoho_sign: t('Send documents to sign and track signatures.'),
  zoho_survey: t('Send survey invitations by email or SMS.'),
  zoho_work_drive: t('Find, organize and share files.'),
  zoho_calendar: t('Check your schedule and set up events.'),
  zoho_mail: t('Read, draft and send your mail.'),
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
