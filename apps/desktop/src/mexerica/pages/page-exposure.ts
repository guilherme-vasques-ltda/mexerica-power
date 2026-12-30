import { pageExpired } from '../../../shared/mexerica/pages.ts'

import type { ListedPage } from '../../../shared/mexerica/pages'

export type PageExposure = 'public' | 'pending' | 'private' | 'expired' | 'deleting'

/** A queued revision does not take down the version already available at the address. */
export function pageExposure(page: ListedPage, now: number): PageExposure {
  if (page.deleting) return 'deleting'
  if (pageExpired(page, now)) return 'expired'
  if (page.visibility === 'link') return 'public'

  return page.review?.status === 'pending' ? 'pending' : 'private'
}
