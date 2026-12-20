export const DEFAULT_WEB_BASE_URL = 'https://web.mexerica.app'
export const PRODUCT_SITE_URL = 'https://www.mexerica.app'
export const CHANGELOG_INDEX_URL = `${PRODUCT_SITE_URL}/changelog`

// The site publishes "What's new" in English, Portuguese and Spanish; every other language reads English.
const CHANGELOG_PAGES = {
  en: CHANGELOG_INDEX_URL,
  pt: `${PRODUCT_SITE_URL}/pt/changelog`,
  es: `${PRODUCT_SITE_URL}/es/changelog`,
}

/** The "What's new" page for an app language such as 'pt-BR' or 'es-AR'. */
export function changelogIndexUrl(locale: string): string {
  const base = locale.split('-')[0]

  return base === 'pt' || base === 'es' ? CHANGELOG_PAGES[base] : CHANGELOG_PAGES.en
}

/** The feed of entries in that language (version 1, read by changelog-feed.ts). */
export function changelogFeedUrl(locale: string): string {
  return `${changelogIndexUrl(locale)}/feed.json`
}

/** Whether a URL is one of the "What's new" pages, in any of the site's languages. */
export function isChangelogPage(url: string): boolean {
  return Object.values(CHANGELOG_PAGES).some((page) => url.startsWith(`${page}/`))
}
