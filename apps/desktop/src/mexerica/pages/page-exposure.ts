import { pageExpired } from '../../../shared/mexerica/pages.ts'

import type { ListedPage } from '../../../shared/mexerica/pages'

export type PageExposure = 'public' | 'pending' | 'private' | 'expired' | 'deleting'

/** A queued revision does not take down the version already available at the address. */
export function pageExposure(page: ListedPage, now: number): PageExposure {
  const expired = pageExpired(page, now)
  const open = page.visibility === 'link' && !expired

  if (page.deleting && !(page.stillOnline && open)) return 'deleting'
  if (expired) return 'expired'
  if (open) return 'public'

  return page.review?.status === 'pending' ? 'pending' : 'private'
}
