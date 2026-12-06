/**
 * Where a catalog service sits in the apps' Connectors grid, read from the categories the
 * catalog provider gives each toolkit (`meta.categories`). This is the only place that maps
 * provider categories to ours: the route sends the result as the optional `category` field,
 * and a service with no mapped category simply leaves it out ("More services" in the apps).
 */

/**
 * A service in several categories takes the first of these it has. The narrow, task-shaped
 * categories come first; the broad ones that many unrelated services share (productivity,
 * developer tools, automation, AI) come last, so they only decide when nothing else does.
 */
const PRIORITY = [
  'design',
  'meetings',
  'finance',
  'ecommerce',
  'hr',
  'education',
  'sales',
  'marketing',
  'messaging',
  'document',
  'analytics',
  'media',
  'project-management',
  'developer-tools',
  'automation',
  'ai',
] as const

/** Our stable category ids: the only values the `category` field of a service can take. */
export type CatalogCategory = (typeof PRIORITY)[number]

/**
 * Provider category → ours. Keys are normalized (see `categoryKey`), so the provider's id
 * (`developer-tools`) and its display name (`Developer Tools & DevOps`) both match.
 */
const PROVIDER_CATEGORY: Record<string, CatalogCategory> = {
  'collaboration-and-communication': 'messaging',
  'collaboration-communication': 'messaging',
  communication: 'messaging',
  'productivity-and-project-management': 'project-management',
  'productivity-project-management': 'project-management',
  productivity: 'project-management',
  'project-management': 'project-management',
  'document-and-file-management': 'document',
  'document-file-management': 'document',
  'design-and-creative-tools': 'design',
  'design-creative-tools': 'design',
  design: 'design',
  'scheduling-and-booking': 'meetings',
  'scheduling-booking': 'meetings',
  scheduling: 'meetings',
  crm: 'sales',
  'sales-and-customer-support': 'sales',
  'sales-customer-support': 'sales',
  'marketing-and-social-media': 'marketing',
  'marketing-social-media': 'marketing',
  'social-media': 'marketing',
  'advertising-and-marketing': 'marketing',
  'advertising-marketing': 'marketing',
  marketing: 'marketing',
  'finance-and-accounting': 'finance',
  'finance-accounting': 'finance',
  finance: 'finance',
  'e-commerce': 'ecommerce',
  ecommerce: 'ecommerce',
  'hr-and-recruiting': 'hr',
  'hr-recruiting': 'hr',
  'education-and-lms': 'education',
  'education-lms': 'education',
  education: 'education',
  'data-and-analytics': 'analytics',
  'data-analytics': 'analytics',
  analytics: 'analytics',
  'ai-and-machine-learning': 'ai',
  'ai-machine-learning': 'ai',
  'developer-tools-and-devops': 'developer-tools',
  'developer-tools-devops': 'developer-tools',
  'developer-tools': 'developer-tools',
  'workflow-automation': 'automation',
  'entertainment-and-media': 'media',
  'entertainment-media': 'media',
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
 * an `id` and/or a `name` (the one that maps wins). Anything else is skipped.
 */
export function providerCategories(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []

  return raw.flatMap((entry: unknown) => {
    const fields =
      typeof entry === 'string'
        ? [entry]
        : entry && typeof entry === 'object'
          ? [(entry as { id?: unknown }).id, (entry as { name?: unknown }).name]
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

/** Our category for a toolkit's `meta.categories`, or null when none of them is mapped. */
export function catalogCategory(raw: unknown): CatalogCategory | null {
  const ours = new Set(providerCategories(raw).flatMap((key) => mapped(key) ?? []))

  return PRIORITY.find((category) => ours.has(category)) ?? null
}

/** Whether a provider category key has a place in our grid (used by the measurement report). */
export function isMappedCategory(key: string) {
  return mapped(key) !== undefined
}
