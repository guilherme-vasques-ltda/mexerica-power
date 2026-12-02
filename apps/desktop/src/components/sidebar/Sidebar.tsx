import clsx from 'clsx'
import { memo, useState } from 'react'

import { useSuspendTitlebarDrag } from '../../hooks/useSuspendTitlebarDrag'
import { RAIL_WIDTH } from '../../mexerica/shell/AppRail'
import { TopBar } from '../../mexerica/shell/TopBar'
import { useAppRail } from '../../mexerica/shell/useAppRail'
import { useTopBar } from '../../mexerica/shell/useTopBar'
import { RenameConversationDialog } from '../agent/panel/ConversationTitleEditor'
import { openBotChannel } from '../channels/botChannel'
import { SIDEBAR_PANEL_PADDING_CLASS } from '../SidebarNavItem'

import { isChatSection, withChatSections, withSectionActions } from './chat-sections'
import { SidebarHeaderBar, SidebarTeamSwitcher } from './header'
import { SidebarItemContextMenu } from './item-context-menu'
import { SidebarBackControl, SidebarNavStack } from './nav-stack'
import { SidebarIdentitySelector } from './parts'
import { useRowConfirms } from './row-confirms'
import { chatSectionActions, useProjectRows } from './section-actions'
import { SidebarSectionList } from './sections-list'
import { teamSections } from './sections-services'
import { SidebarTeamPages } from './SidebarTeamPages'
import { settingsBackTarget } from './types'
import { useChatNavKeys } from './use-chat-nav-keys'
import { useSidebarChrome } from './use-sidebar-chrome'
import { useSidebarChats, useSidebarCrdSections } from './use-sidebar-data'
import { useSidebarFavorites } from './use-sidebar-favorites'
import { useSidebarMode } from './useSidebarMode'
import { sectionsFor, sidebarView } from './view'

import type { ItemMenuRequest, SidebarProps } from './types'

export const Sidebar = memo(function Sidebar(props: SidebarProps) {
  const {
    scope,
    active,
    agentSessionId = null,
    chatShown = true,
    onChatArchived,
    currentHref = null,
    onSelect,
    onOpenPath,
    onOpenKey,
    scopeChipForPath,
    kubeconfigContext = null,
    user,
    grafanaInstance,
    teamSegment,
    identitySegment,
    repositoryNav,
    canGoBack = false,
    canGoForward = false,
    history,
    onBack,
    onForward,
    onSidebarBack,
    hierarchy,
    onOpenComputers,
    onOpenSettings,
    onOpenMyPreferences,
    onSearch,
    onCreateTeam,
    rootIntegrations,
    rootIntegrationsLoading = false,
    collapsed = false,
    onToggleCollapse,
    dynamicNavigation = false,
    chatNavKeysLive = false,
  } = props
  const [renameTarget, setRenameTarget] = useState<{ sessionId: string; title: string } | null>(
    null,
  )
  const [sidebarPage, changeSidebarPage] = useSidebarMode(scope.teamId, agentSessionId)
  const teamId = scope.teamId
  const chrome = useSidebarChrome({ teamId, collapsed, leading: RAIL_WIDTH })
  const { width, dragging, setDragging, peek, setPeek } = chrome
  const { agentSessions, chatItems, newChatActive, archiveChat, unlinkChat, archivingIds } =
    useSidebarChats({
      teamId,
      agentSessionId,
      chatShown,
      onArchived: onChatArchived,
      onBotArchiveSelect: chatShown && sidebarPage === 0 ? onSelect : undefined,
    })
  const teamScope = { kind: 'team' as const, teamId }
  const navigationScope = dynamicNavigation ? scope : teamScope
  const customResourceTypeSections = useSidebarCrdSections({
    scope: navigationScope,
    kubeconfigContext: dynamicNavigation ? kubeconfigContext : null,
    active,
  })
  const sections = dynamicNavigation
    ? sectionsFor(
        scope,
        active,
        grafanaInstance,
        repositoryNav,
        rootIntegrations,
        rootIntegrationsLoading,
        chatItems,
        customResourceTypeSections,
      )
    : teamSections(rootIntegrations, rootIntegrationsLoading, chatItems)
  const view = dynamicNavigation
    ? sidebarView(scope, active, grafanaInstance, repositoryNav)
    : { key: `team:${teamId}`, level: 0 }
  const teamView = view.level === 0
  const settingsBack = dynamicNavigation ? settingsBackTarget(scope, active) : null
  const { favoriteMatch, canFavorite, toggleFavorite, favoriteItems, botPins } =
    useSidebarFavorites({
      userId: user?.id ?? '',
      teamId,
      teamView,
      sections,
      currentHref,
      scopeChipForPath,
      onOpenPath,
      onOpenKey,
    })
  const [itemMenu, setItemMenu] = useState<ItemMenuRequest | null>(null)
  const confirms = useRowConfirms(teamId, archiveChat)
  const projects = useProjectRows(teamId, onSelect, chrome.toggleGroup)
  const openBot = (botId: string) => openBotChannel(teamId, botId, onSelect)
  const renderSections = withChatSections(sections, openBot, projects.rows)

  if (dynamicNavigation && teamView && favoriteItems.length > 0) {
    renderSections.splice(1, 0, { title: 'Favorites', items: favoriteItems })
  }
  const sidebarSections = withSectionActions(
    dynamicNavigation
      ? renderSections
      : renderSections.filter((section, index) => index === 0 || isChatSection(section)),
    chatSectionActions(teamId, onSelect),
  )

  useChatNavKeys(
    teamView
      ? sidebarSections.filter(
          (section) =>
            sidebarPage !== 2 && section.title === (sidebarPage === 0 ? 'Channels' : 'Tasks'),
        )
      : sidebarSections,
    chrome.isGroupCollapsed,
    onSelect,
    chatNavKeysLive,
  )
  const listProps = {
    scope: teamScope,
    active,
    teamView,
    newChatActive,
    archivingIds,
    isGroupCollapsed: chrome.isGroupCollapsed,
    toggleGroup: chrome.toggleGroup,
    favoriteMatch,
    canFavorite,
    toggleFavorite,
    botPins,
    onItemMenu: setItemMenu,
    onSelect: projects.select,
    onOpenKey,
  }
  const showSidebar = !collapsed || peek
  const { rail, changePage, archive } = useAppRail(props, {
    teamView,
    sections: sidebarSections,
    chatItems,
    openBot,
    projectRows: projects.rows,
    listProps,
    page: sidebarPage,
    onPage: changeSidebarPage,
  })
  const headerProps = {
    collapsed,
    onToggleCollapse,
    canGoBack,
    canGoForward,
    onBack,
    onForward,
    history,
    chatOf: (id: string) => agentSessions.find((chat) => chat.sessionId === id),
    onSearch,
    ...{ teamSegment, onOpenComputers, onOpenSettings, onOpenMyPreferences, onCreateTeam },
  }
  // The window's top bar takes the header and the team switcher when there is one.
  const topBar = useTopBar(<TopBar {...headerProps} />)

  useSuspendTitlebarDrag(collapsed && peek)

  return (
    <>
      {rail}
      <div
        aria-hidden
        className={clsx('flex-shrink-0', !dragging && 't-resize')}
        style={{ width: collapsed ? 0 : width }}
      />
      {collapsed && (
        <div
          className="absolute top-0 bottom-0 z-30 w-2.5"
          style={{ left: RAIL_WIDTH }}
          onMouseEnter={() => setPeek(true)}
        />
      )}
      <aside
        style={{
          left: RAIL_WIDTH,
          width,
          // Hidden, it slides out from under the rail, past the window's edge.
          transform: showSidebar
            ? 'translateX(0)'
            : `translateX(calc(-100% - ${String(RAIL_WIDTH)}px))`,
        }}
        onMouseEnter={collapsed ? () => setPeek(true) : undefined}
        // Only leaving past the trailing edge dismisses the peek.
        onMouseLeave={
          collapsed ? (event) => setPeek(event.clientX < RAIL_WIDTH + width) : undefined
        }
        data-focus-region={showSidebar ? 'sidebar' : undefined}
        className={clsx(
          'sidebar-surface absolute top-0 bottom-0 z-40 flex flex-col',
          'transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
          showSidebar ? 'pointer-events-auto' : 'pointer-events-none',
          // Lift the panel off the content while it floats; docked it sits flush.
          collapsed && peek && 'is-floating shadow-2xl rounded-r-xl',
        )}
      >
        {!collapsed && (
          <div
            onMouseDown={() => setDragging(true)}
            className={clsx(
              'absolute right-0 top-[55px] bottom-3 w-0.5 cursor-col-resize z-10',
              dragging ? 'bg-action-primary/30' : 'hover:bg-state-hover',
            )}
          />
        )}
        {!topBar && <SidebarHeaderBar {...headerProps} />}
        {!topBar && <SidebarTeamSwitcher {...headerProps} loading={false} />}
        {teamView ? (
          <SidebarTeamPages
            page={sidebarPage}
            onPage={changePage}
            archive={archive}
            sections={sidebarSections}
            listProps={listProps}
            onScroll={chrome.handleNavScroll}
          />
        ) : (
          <nav
            onScroll={chrome.handleNavScroll}
            className={clsx(
              SIDEBAR_PANEL_PADDING_CLASS,
              'flex-1 overflow-x-hidden overflow-y-auto scrollbar-thin scrollbar-overlay',
              'border-t border-transparent transition-colors duration-200 data-[scrolled]:border-line-control/60',
            )}
          >
            <SidebarNavStack viewKey={view.key} level={view.level}>
              {dynamicNavigation && !settingsBack && onSidebarBack && (
                <SidebarBackControl hierarchy={hierarchy} onBack={() => onSidebarBack()} />
              )}
              <SidebarSectionList {...listProps} sections={sidebarSections} />
            </SidebarNavStack>
          </nav>
        )}
        {dynamicNavigation &&
          identitySegment &&
          (scope.kind === 'aws-account' || scope.kind === 'gcp-project') && (
            <div className="px-3.5 pt-2.5 pb-3.5 titlebar-no-drag border-t border-line-control/60">
              <SidebarIdentitySelector scope={scope} segment={identitySegment} />
            </div>
          )}
      </aside>
      {renameTarget && (
        <RenameConversationDialog
          key={renameTarget.sessionId}
          {...renameTarget}
          teamId={teamId}
          onClose={() => setRenameTarget(null)}
        />
      )}
      {confirms.dialogs}
      {itemMenu && (
        <SidebarItemContextMenu
          menu={itemMenu}
          teamId={teamId}
          onClose={() => setItemMenu(null)}
          canFavorite={canFavorite}
          favoriteMatch={favoriteMatch}
          toggleFavorite={toggleFavorite}
          archiveChat={archiveChat}
          {...confirms.menuProps}
          unlinkChat={unlinkChat}
          renameChat={(sessionId, title) => setRenameTarget({ sessionId, title })}
        />
      )}
    </>
  )
})
