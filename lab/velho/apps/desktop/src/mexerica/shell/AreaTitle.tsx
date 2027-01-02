import clsx from 'clsx'

import { t } from '../../i18n'

import type { SidebarPage } from '../../components/sidebar/swipe-gesture'
import type { ReactNode } from 'react'

const titles = () => [t('Conversations'), t('Tasks'), t('Inbox')] as const

/** The name of the area the list shows, at the top of the list card. */
export function AreaTitle({ page, screen }: { page: SidebarPage; screen?: boolean }) {
  return (
    <h2
      data-area-title=""
      className={clsx(
        'shrink-0 truncate px-4 pt-3 pb-1 text-primary',
        screen ? 'text-[14px] font-bold' : 'text-[15px] font-semibold tracking-tight',
      )}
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
  screen,
}: {
  teamView: boolean
  page: SidebarPage
  berga?: ReactNode
  /** Berga's new screen, where Berga stands alone above the Conversations, with no title. */
  screen?: boolean
}) {
  if (!teamView) return null
  if (screen && page === 0) return <div data-berga-top="">{berga}</div>

  return (
    <>
      {page === 0 && berga}
      <AreaTitle page={page} screen={screen} />
    </>
  )
}
