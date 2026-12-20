// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { locale } from '../i18n/index.ts'
import { changelogIndexUrl } from '../mexerica/product-urls.ts'

import type { ChangelogEntry } from '../types/team'

/** The full "What's new" page, in the app's language when the site has it. */
export const CHANGELOG_INDEX_URL = `${changelogIndexUrl(locale)}/`

export const LAST_SEEN_KEY = 'nuphos.whats-new.last-seen-slug'

export function hasUnread(entries: ChangelogEntry[], lastSeenSlug: string | null): boolean {
  const latest = entries.at(0)

  return latest !== undefined && latest.slug !== lastSeenSlug
}

export function readStoredSlug(key: string): string | null {
  if (typeof window === 'undefined') return null
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function storeSlug(key: string, slug: string) {
  try {
    localStorage.setItem(key, slug)
  } catch {
    // storage unavailable — the entry just reads as unread next launch; harmless.
  }
}
