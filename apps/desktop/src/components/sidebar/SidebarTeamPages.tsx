// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useRef } from 'react'

import { SidebarArchiveSection } from './SidebarArchiveSection'
import { SidebarInboxPage } from './SidebarInboxPage'
import { SidebarPageList } from './SidebarPageList'
import { SidebarSwipePages } from './SidebarSwipePages'

import type { SidebarArchive } from '../../mexerica/shell/useSidebarArchive'
import type { SidebarSectionList } from './sections-list'
import type { SidebarPage } from './swipe-gesture'
import type { Section, SidebarLifecycle } from './types'
import type { ComponentProps, UIEventHandler } from 'react'

/**
 * The Bots, Tasks and Inbox pages. Their tabs live in the icon rail, which owns
 * the counts and the page navigation (`useSidebarModeNavigation`); `onPage` is
 * that navigation, so a swipe opens what a tab press would.
 */
export function SidebarTeamPages({
  page,
  onPage,
  sections,
  partial,
  listProps,
  onScroll,
  archive,
  lifecycle,
  sidebarVisible,
}: {
  page: SidebarPage
  onPage: (page: SidebarPage) => void
  sections: Section[]
  /** More rows may still come, so a page without any is still loading. */
  partial?: boolean
  listProps: Omit<ComponentProps<typeof SidebarSectionList>, 'sections'>
  onScroll: UIEventHandler<HTMLElement>
  /** The archived list, opened from a page over the bottom of the pages. */
  archive?: SidebarArchive
  lifecycle?: SidebarLifecycle
  sidebarVisible: boolean
}) {
  const row = useRef<HTMLDivElement>(null)
  const content = (index: 0 | 1) => (
    <SidebarPageList
      key={`${listProps.scope.teamId}:${String(index)}`}
      page={index}
      activePage={page === index}
      sidebarVisible={sidebarVisible}
      sections={sections}
      partial={partial}
      listProps={listProps}
      onScroll={onScroll}
      lifecycle={lifecycle}
      onOpenArchive={archive?.available ? archive.show : undefined}
    />
  )

  return (
    <div data-mode-pages className="flex min-h-0 flex-1 flex-col">
      <SidebarSwipePages
        page={page}
        onPage={onPage}
        pages={[
          content(0),
          content(1),
          <SidebarInboxPage
            teamId={listProps.scope.teamId}
            onOpenInbox={() => onPage(2)}
            onScroll={onScroll}
          />,
        ]}
      />
      {/* The archived list rises from here, across the width of the pages. */}
      <div ref={row} aria-hidden className="h-0 shrink-0" />
      {archive && <SidebarArchiveSection listProps={listProps} row={row} archive={archive} />}
    </div>
  )
}
