import { t } from '../../i18n'

import type { SidebarPage } from '../../components/sidebar/swipe-gesture'
import type { ReactNode } from 'react'

const titles = () => [t('Conversations'), t('Tasks'), t('Inbox')] as const

/** The name of the area the list shows, at the top of the list card. */
export function AreaTitle({ page }: { page: SidebarPage }) {
  return (
    <h2
      data-area-title=""
      className="shrink-0 truncate px-4 pt-3 pb-1 text-[15px] font-semibold tracking-tight text-primary"
    >
      {titles()[page]}
    </h2>
  )
}

/**
 * The top of the list card on the team's own pages: the area's name, and BERGA's
 * row only with the Bots. Elsewhere (an open scope) nothing.
 */
export function ListTop({
  teamView,
  page,
  berga,
}: {
  teamView: boolean
  page: SidebarPage
  berga?: ReactNode
}) {
  if (!teamView) return null

  return (
    <>
      {page === 0 && berga}
      <AreaTitle page={page} />
    </>
  )
}
