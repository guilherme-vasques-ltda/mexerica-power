export const DEFAULT_WEB_BASE_URL = 'https://web.mexerica.app'
export const PRODUCT_SITE_URL = 'https://www.mexerica.app'
export const DOCS_URL = 'https://docs.mexerica.app'

// The languages whose "What's new" page the documentation has; Spanish reads the Argentine one.
const CHANGELOG_FOLDERS: Partial<Record<string, string>> = {
  bn: 'bn',
  de: 'de',
  es: 'es-ar',
  'es-AR': 'es-ar',
  fr: 'fr',
  gn: 'gn',
  hi: 'hi',
  it: 'it',
  pl: 'pl',
  'pt-BR': 'pt-br',
  'pt-PT': 'pt-pt',
  ru: 'ru',
  uk: 'uk',
  ur: 'ur',
}

/** The full "What's new" page, in the app's language when the site has it, or in English. */
export const changelogUrl = (locale: string) =>
  `${DOCS_URL}/${CHANGELOG_FOLDERS[locale] ?? 'en'}/changelog`
