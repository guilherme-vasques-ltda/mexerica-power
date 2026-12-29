import { loadReleaseNews, NEWS_VERSIONS } from './releases/index.ts'

import type { Locale } from '../../i18n/languages.ts'

export type NewsKind = 'new' | 'improved' | 'fixed'

export type ReleaseNews = {
  /** The day the version came out, YYYY-MM-DD. */
  date: string
  items: { kind: NewsKind; text: Record<Locale, string> }[]
}

export type NewsPage = ReleaseNews & { version: string }

const byVersion = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true })

/** Every version with news in this app, oldest first. The last one is the app's own. */
export const VERSIONS = NEWS_VERSIONS.toSorted(byVersion)

export const versionsAfter = (seen: string) =>
  VERSIONS.filter((version) => byVersion(version, seen) > 0)

export const loadNews = (versions: string[]): Promise<NewsPage[]> =>
  Promise.all(versions.map(async (version) => ({ version, ...(await loadReleaseNews(version)) })))
