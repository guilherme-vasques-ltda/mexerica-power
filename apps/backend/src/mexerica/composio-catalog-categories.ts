/**
 * Where a catalog service sits in the apps' Connectors grid, read from the categories the
 * catalog provider gives each toolkit (`meta.categories`). This is the only place that maps
 * provider categories to ours: the route sends the result as the optional `category` field and
 * Desktop, iOS and Android file the service by it, so the three lists agree. A service with no
 * mapped category leaves the field out ("More services" in the apps).
 */

/**
 * A service in several categories takes the first of these it has. The narrow, task-shaped
 * categories come first; the broad ones that many unrelated services share (productivity,
 * developer tools, AI) come last, so they only decide when nothing else does.
 */
const PRIORITY = [
  'maps',
  'social',
  'media',
  'meetings',
  'finance',
  'sales',
  'design',
  'messaging',
  'document',
  'project-management',
  'research',
  'databases',
  'observability',
  'infrastructure',
  'ai',
  'source-control',
] as const

/** Our stable category ids: the only values the `category` field of a service can take. */
export type CatalogCategory = (typeof PRIORITY)[number]

/**
 * Provider category → ours, by the provider's slug. Keys are normalized (see `categoryKey`), so
 * the slug (`video-&-audio`) and the display name (`Video & Audio`) both match.
 */
const PROVIDER_CATEGORY: Record<string, CatalogCategory> = {
  'places-and-weather': 'maps',
  'social-media-accounts': 'social',
  'social-media-marketing': 'social',
  'social-and-creator-data': 'social',
  'video-and-audio': 'media',
  'audio-and-speech': 'media',
  transcription: 'media',
  'media-generation': 'media',
  'video-generation': 'media',
  'lifestyle-and-entertainment': 'media',
  'news-and-lifestyle': 'media',
  gaming: 'media',
  fitness: 'media',
  'scheduling-and-booking': 'meetings',
  calendar: 'meetings',
  'video-conferencing': 'meetings',
  'event-management': 'meetings',
  webinars: 'meetings',
  'ai-meeting-assistants': 'meetings',
  accounting: 'finance',
  'payment-processing': 'finance',
  'proposal-and-invoice-management': 'finance',
  taxes: 'finance',
  fundraising: 'finance',
  'market-data': 'finance',
  crm: 'sales',
  'sales-and-crm': 'sales',
  'contact-management': 'sales',
  'ai-sales-tools': 'sales',
  'customer-support': 'sales',
  support: 'sales',
  'customer-appreciation': 'sales',
  'call-tracking': 'sales',
  reviews: 'sales',
  'ads-and-conversion': 'sales',
  marketing: 'sales',
  'marketing-automation': 'sales',
  ecommerce: 'sales',
  commerce: 'sales',
  'people-and-contact-data': 'sales',
  'images-and-design': 'design',
  'team-chat': 'messaging',
  communication: 'messaging',
  'team-collaboration': 'messaging',
  'phone-and-sms': 'messaging',
  notifications: 'messaging',
  email: 'messaging',
  'email-newsletters': 'messaging',
  'transactional-email': 'messaging',
  'drip-emails': 'messaging',
  documents: 'document',
  'documents-and-ocr': 'document',
  spreadsheets: 'document',
  'file-management-and-storage': 'document',
  'content-and-files': 'document',
  notes: 'document',
  'bookmark-managers': 'document',
  signatures: 'document',
  'forms-and-surveys': 'document',
  'ai-document-extraction': 'document',
  'project-management': 'project-management',
  'task-management': 'project-management',
  'product-management': 'project-management',
  'time-tracking-software': 'project-management',
  productivity: 'project-management',
  'human-resources': 'project-management',
  'hr-talent-and-recruitment': 'project-management',
  analytics: 'research',
  'business-intelligence': 'research',
  dashboards: 'research',
  'web-scraping-and-browser': 'research',
  'web-search-and-research': 'research',
  'ai-web-scraping': 'research',
  'seo-and-ai-visibility': 'research',
  'company-data': 'research',
  'legal-and-public-records': 'research',
  education: 'research',
  'online-courses': 'research',
  databases: 'databases',
  'server-monitoring': 'observability',
  'it-operations': 'observability',
  'security-and-identity-tools': 'infrastructure',
  'internet-of-things': 'infrastructure',
  'artificial-intelligence': 'ai',
  'ai-agents': 'ai',
  'ai-content-generation': 'ai',
  'ai-models': 'ai',
  'ai-assistants': 'ai',
  'ai-chatbots': 'ai',
  'ai-safety-compliance-detection': 'ai',
  'developer-tools': 'source-control',
  'app-builder': 'source-control',
  'website-builders': 'source-control',
  'website-and-app-building': 'source-control',
  'url-shortener': 'source-control',
}

/**
 * Services the provider's categories file wrongly or not at all, kept by slug. The first group is
 * the filing Desktop, iOS and Android already had for these before the server sent it; the last
 * one keeps the big social networks under "Social media", whatever else the provider tags them.
 */
const SLUG_CATEGORY: Record<string, CatalogCategory> = {
  outlook: 'messaging',
  microsoft_teams: 'messaging',
  whatsapp: 'messaging',
  telegram: 'messaging',
  intercom: 'messaging',
  zendesk: 'messaging',
  gmail: 'messaging',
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
  googledrive: 'document',
  canva: 'design',
  miro: 'design',
  zoom: 'meetings',
  calendly: 'meetings',
  googlemeet: 'meetings',
  cal: 'meetings',
  googlecalendar: 'meetings',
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
  datadog: 'observability',
  google_maps: 'maps',
  googletasks: 'project-management',
  perplexityai: 'ai',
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

export function categoryKey(value: string) {
  return value
    .toLowerCase()
    .replaceAll('&', ' and ')
    .split(/[^a-z0-9]+/u)
    .filter(Boolean)
    .join('-')
}

/**
 * The provider's categories as keys, whatever shape they come in: a string, or an object with
 * a `slug`, an `id` and/or a `name` (the one that maps wins). Anything else is skipped.
 */
export function providerCategories(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []

  return raw.flatMap((entry: unknown) => {
    const fields =
      typeof entry === 'string'
        ? [entry]
        : entry && typeof entry === 'object'
          ? [
              (entry as { slug?: unknown }).slug,
              (entry as { id?: unknown }).id,
              (entry as { name?: unknown }).name,
            ]
          : []
    const keys = fields.flatMap((field) =>
      typeof field === 'string' && categoryKey(field) ? [categoryKey(field)] : [],
    )
    const key = keys.find((candidate) => mapped(candidate)) ?? keys[0]

    return key ? [key] : []
  })
}

function mapped(key: string): CatalogCategory | undefined {
  return Object.hasOwn(PROVIDER_CATEGORY, key) ? PROVIDER_CATEGORY[key] : undefined
}

/**
 * Our category for a toolkit: the slug's own filing when it has one, else the first of our
 * categories, in priority order, that one of its `meta.categories` maps to; null when none does.
 */
export function catalogCategory(raw: unknown, slug?: string): CatalogCategory | null {
  const own =
    slug !== undefined && Object.hasOwn(SLUG_CATEGORY, slug) ? SLUG_CATEGORY[slug] : undefined

  if (own) return own

  const ours = new Set(providerCategories(raw).flatMap((key) => mapped(key) ?? []))

  return PRIORITY.find((category) => ours.has(category)) ?? null
}

/** Whether a provider category key has a place in our grid (used by the measurement report). */
export function isMappedCategory(key: string) {
  return mapped(key) !== undefined
}
