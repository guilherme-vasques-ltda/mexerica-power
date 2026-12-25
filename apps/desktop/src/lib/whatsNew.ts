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
