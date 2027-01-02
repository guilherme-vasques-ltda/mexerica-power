// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { DatabaseConnection } from '../../../types'
import type { ReactNode } from 'react'
import type { AccountSet, WorkspaceTabState } from '../../workspaceTabState'

export type TabDropPlacement = 'before' | 'after'

export type WorkspaceTabsProps = {
  userId: string
  tabs: WorkspaceTabState[]
  activeTabId: string | null
  accounts: AccountSet | undefined
  databaseConnectionsByTeam: Record<string, DatabaseConnection[] | undefined>
  onSelect: (id: string) => void
  onNew: () => void
  /** Returns the tab selected after closing, or null if the strip is empty. */
  onClose: (id: string) => string | null
  onDuplicate: (id: string) => void
  onCloseOthers: (id: string) => void
  onReorder: (tabId: string, targetTabId: string, placement: TabDropPlacement) => void
  onCopyPageUrl: (href: string) => void | Promise<void>
  /** The link a new window opens to show a tab; null when only this window holds its page. */
  pageWindowUrl: (tabId: string) => string | null
  /** The conversation this strip's dock belongs to; a starred artifact keeps it. */
  conversationId: string | null
  sidebarCollapsed?: boolean
  onToggleSidebarCollapse?: () => void
  /** Shown before the tabs, e.g. the way back from an expanded dock. */
  leading?: ReactNode
  /** Shown after the tabs, at the strip's trailing end. */
  trailing?: ReactNode
}

export type TabContextMenuState = {
  tabId: string
  browser?: boolean
  href: string
  appHref: string
  title: string
  teamId: string
  x: number
  y: number
}
