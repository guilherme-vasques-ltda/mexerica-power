import { withChatSections } from '../../components/sidebar/chat-sections'
import { teamSections } from '../../components/sidebar/sections-services'
import { useSidebarArchive } from '../../components/sidebar/useSidebarArchive'
import { useSidebarCounts } from '../../components/sidebar/useSidebarCounts'
import { useSidebarModeNavigation } from '../../components/sidebar/useSidebarModeNavigation'

import { AppRail } from './AppRail'

import type { SidebarSectionList } from '../../components/sidebar/sections-list'
import type { SidebarPage } from '../../components/sidebar/swipe-gesture'
import type { Item, Section, SidebarProps } from '../../components/sidebar/types'
import type { ComponentProps } from 'react'

type RailContext = {
  /** The team's own list is showing, not a cloud account, cluster, Grafana or repository. */
  teamView: boolean
  /** The sections the list shows. */
  sections: Section[]
  /** The team's chats, for the tabs' counts while a scope is open. */
  chatItems: Item[] | undefined
  openBot: (botId: string) => void
  projectRows: (tasks: Item[]) => Item[]
  listProps: Omit<ComponentProps<typeof SidebarSectionList>, 'sections'>
  page: SidebarPage
  /** Stores the page shown (`useSidebarMode`). */
  onPage: (page: SidebarPage) => void
}

/**
 * Everything the icon rail shares with the list: the tabs' counts and the Dock
 * badge, the page navigation a tab press and a swipe both use, and the archived
 * list the Settings menu opens. Returns the rail to draw and what the pages need.
 */
export function useAppRail(props: SidebarProps, context: RailContext) {
  const { scope, active, onSelect, onSidebarBack } = props
  const { teamView, listProps } = context
  const teamId = scope.teamId
  // In an open scope the list shows that scope; the tabs still count the team's chats.
  const pageSections = teamView
    ? context.sections
    : withChatSections(
        teamSections(undefined, false, context.chatItems),
        context.openBot,
        context.projectRows,
      )
  const counts = useSidebarCounts(pageSections, teamId)
  const changePage = useSidebarModeNavigation(context.onPage, pageSections, listProps)
  const archive = useSidebarArchive(teamId)
  // From an open scope a tab goes back to the team's list on that page, the
  // way the list's Back control goes; with nowhere to go back to, it opens the page.
  const pickTab = (next: SidebarPage) => {
    if (!teamView) context.onPage(next)
    if (!teamView && onSidebarBack) onSidebarBack()
    else changePage(next)
  }
  // In an open scope the pages are not there to hold the list: the Archive page opens instead.
  const showArchive = teamView ? archive.show : () => onSelect('team.archived-chats')
  const openArchive = archive.available ? showArchive : undefined
  const rail = (
    <AppRail
      tabs={{ page: context.page, onPage: pickTab, counts }}
      stats={{ teamId, active, agentSessionId: props.agentSessionId ?? null, onSelect }}
      connectors={{
        open: props.connectorsOpen ?? false,
        onOpen: () => onSelect('team.integrations'),
      }}
      onOpenMyPreferences={props.onOpenMyPreferences}
      onOpenSettings={props.onOpenSettings}
      onOpenComputers={props.onOpenComputers}
      onOpenArchive={openArchive}
      onOpenShortcutsHelp={props.onOpenShortcutsHelp}
      user={props.user}
      onOpenUserSettings={props.onOpenUserSettings}
      onLogout={props.onLogout}
      pendingInvitations={props.pendingInvitations}
      onAcceptInvitation={props.onAcceptInvitation}
      onRejectInvitation={props.onRejectInvitation}
    />
  )

  return { rail, changePage, archive }
}
