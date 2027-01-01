// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; the project memory dialog adds its line */
import clsx from 'clsx'
import { memo, useState } from 'react'

import { useSuspendTitlebarDrag } from '../../hooks/useSuspendTitlebarDrag'
import { isFullWidthTeamPage } from '../../lib/teamOverviewNav'
import { groupAgentChats } from '../../mexerica/bot-bridge/agentGroups'
import { useExternalBots } from '../../mexerica/bot-bridge/useExternalBots'
import {
  useConversationArchiveGate,
  useConversationLifecycleActions,
} from '../../mexerica/conversation-lifecycle/queries'
import { SnoozeUntilDialog } from '../../mexerica/conversation-lifecycle/SnoozeUntilDialog'
import { useTaskCompletionMenu } from '../../mexerica/conversation-lifecycle/taskCompletion'
import { useBergaColumn } from '../../mexerica/berga/screen/rail/useBergaColumn'
import { NAMED_RAIL_WIDTH, RAIL_WIDTH } from '../../mexerica/shell/AppRail'
import { towardInlineStart } from '../../mexerica/shell/inline-direction'
import { ListResizeHandle } from '../../mexerica/shell/ListResizeHandle'
import { useAppRail } from '../../mexerica/shell/useAppRail'
import { useSidebarHeader } from '../../mexerica/shell/useTopBar'
import { RenameConversationDialog } from '../agent/panel/ConversationTitleEditor'
import { openBotChannel } from '../channels/botChannel'
import { SIDEBAR_PANEL_PADDING_CLASS } from '../SidebarNavItem'

import { isChatSection, withChatSections, withSectionActions } from './chat-sections'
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
import type { ConversationLifecycleChange } from '../../mexerica/conversation-lifecycle/contract'

export const Sidebar = memo(function Sidebar({
  scope,
  active,
  agentSessionId = null,
  chatShown = true,
  onChatArchived,
  onProjectCommands,
  currentHref = null,
  onSelect,
  onOpenPath,
  onOpenKey,
  scopeChipForPath,
  kubeconfigContext = null,
  user,
  onLogout,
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
  ...rail
}: SidebarProps) {
  const [renameTarget, setRenameTarget] = useState<{
    sessionId: string
    title: string
  } | null>(null)
  const [sidebarPage, changeSidebarPage] = useSidebarMode(scope.teamId, agentSessionId)
  const teamId = scope.teamId
  const fullWidthMainPage = isFullWidthTeamPage(active)
  const canPeek = collapsed && !fullWidthMainPage
  const view = dynamicNavigation
    ? sidebarView(scope, active, grafanaInstance, repositoryNav)
    : { key: `team:${teamId}`, level: 0 }
  const teamView = view.level === 0
  const column = useBergaColumn(teamId, user?.id ?? '', {
    teamView,
    collapsed,
    docked: !collapsed && !fullWidthMainPage,
  })
  const railWidth = column?.named ? NAMED_RAIL_WIDTH : RAIL_WIDTH
  const chrome = useSidebarChrome({ teamId, collapsed: canPeek, leading: railWidth })
  const { width, dragging, setDragging, peek, setPeek } = chrome
  const {
    agentSessions,
    newChatActive,
    archiveChat,
    unlinkChat,
    archivingIds,
    lifecycle,
    ...chats
  } = useSidebarChats({
    teamId,
    userId: user?.id,
    agentSessionId,
    chatShown,
    onArchived: onChatArchived,
    onBotArchiveSelect: chatShown && sidebarPage === 0 ? onSelect : undefined,
  })
  const { setState: setLifecycleState } = useConversationLifecycleActions(teamId)
  const taskCompletion = useTaskCompletionMenu(teamId)
  const archiveGate = useConversationArchiveGate(teamId, archiveChat)
  const [snoozeTarget, setSnoozeTarget] = useState<string | null>(null)
  const changeLifecycle = (sessionId: string, change: ConversationLifecycleChange) => {
    void setLifecycleState(sessionId, change)
  }
  const externalBots = useExternalBots(teamId)
  const chatItems = groupAgentChats(chats.chatItems, externalBots.links, chrome.toggleGroup)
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
  const confirms = useRowConfirms(teamId, archiveGate.requestArchive)
  const projects = useProjectRows(teamId, onSelect, chrome.toggleGroup, onProjectCommands)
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
    currentHref,
  }
  const showSidebar = !fullWidthMainPage && (!collapsed || peek)
  const teamMenu = { onOpenComputers, onOpenSettings, onOpenMyPreferences }
  const appRail = useAppRail(
    {
      ...rail,
      scope,
      active,
      teamSegment,
      onSearch,
      onSelect,
      onOpenPath,
      agentSessionId,
      chatShown,
      user,
      onLogout,
      ...teamMenu,
    },
    {
      teamView,
      // The newest rows alone would count too few, and open another chat than the last one.
      sections: chats.partial ? [] : sidebarSections,
      chatItems: chats.partial ? undefined : chatItems,
      openBot,
      projectRows: projects.rows,
      listProps,
      page: sidebarPage,
      onPage: changeSidebarPage,
      listHidden: !showSidebar,
      column,
    },
  )
  const header = useSidebarHeader({
    collapsed,
    onToggleCollapse: fullWidthMainPage ? undefined : onToggleCollapse,
    canGoBack,
    canGoForward,
    onBack,
    onForward,
    history,
    chatOf: (id: string) => agentSessions.find((chat) => chat.sessionId === id),
    onSearch,
    berga: appRail.berga,
    bergaActions: appRail.actions,
    teamSegment,
    teamId: scope?.teamId,
    ...teamMenu,
    onCreateTeam,
    onLogout,
  })

  useSuspendTitlebarDrag(collapsed && showSidebar)

  return (
    <>
      {appRail.rail}
      {projects.modal}
      <div
        aria-hidden
        className={clsx('sidebar-surface flex-shrink-0', !dragging && 't-resize')}
        style={{ width: collapsed || fullWidthMainPage ? 0 : width }}
      />
      {canPeek && (
        <div
          className="absolute top-0 bottom-0 z-30 w-2.5"
          style={{ insetInlineStart: railWidth }}
          onMouseEnter={() => setPeek(true)}
        />
      )}
      <aside
        inert={!showSidebar}
        style={{
          insetInlineStart: railWidth,
          width,
          // Hidden, it slides out from under the rail, past the window's edge.
          transform: showSidebar ? 'translateX(0)' : towardInlineStart(railWidth),
        }}
        onMouseEnter={collapsed ? () => setPeek(true) : undefined}
        onMouseLeave={collapsed ? () => setPeek(false) : undefined}
        data-focus-region={showSidebar ? 'sidebar' : undefined}
        className={clsx(
          'list-card absolute z-40 flex flex-col',
          'transition-transform motion-reduce:transition-none duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
          showSidebar ? 'pointer-events-auto' : 'pointer-events-none',
          // Lift the card off the content while it floats; docked it sits on the desk.
          collapsed && peek && 'shadow-2xl',
        )}
      >
        {!collapsed && <ListResizeHandle dragging={dragging} onStart={() => setDragging(true)} />}
        {header}
        {teamView ? (
          <SidebarTeamPages
            page={sidebarPage}
            onPage={appRail.changePage}
            archive={appRail.archive}
            sections={sidebarSections}
            partial={chats.partial}
            listProps={listProps}
            lifecycle={lifecycle}
            sidebarVisible={showSidebar}
            berga={
              column && { sessions: agentSessions, openId: chatShown ? agentSessionId : null }
            }
            onScroll={chrome.handleNavScroll}
          />
        ) : (
          <nav
            onScroll={chrome.handleNavScroll}
            className={clsx(
              SIDEBAR_PANEL_PADDING_CLASS,
              'flex-1 overflow-x-hidden overflow-y-auto scrollbar-thin scrollbar-overlay',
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
        {appRail.footer}
        {dynamicNavigation &&
          identitySegment &&
          (scope.kind === 'aws-account' || scope.kind === 'gcp-project') && (
            <div className="px-3.5 pt-2.5 pb-3.5 titlebar-no-drag">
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
      {archiveGate.dialog}
      {snoozeTarget && (
        <SnoozeUntilDialog
          onClose={() => setSnoozeTarget(null)}
          onSnooze={(until) => {
            const sessionId = snoozeTarget

            setSnoozeTarget(null)
            if (sessionId)
              changeLifecycle(sessionId, { state: 'snoozed', until: until.toISOString() })
          }}
        />
      )}
      {itemMenu && (
        <SidebarItemContextMenu
          menu={itemMenu}
          teamId={teamId}
          onClose={() => setItemMenu(null)}
          canFavorite={canFavorite}
          favoriteMatch={favoriteMatch}
          toggleFavorite={toggleFavorite}
          archiveChat={archiveGate.requestArchive}
          {...confirms.menuProps}
          unlinkChat={unlinkChat}
          renameChat={(sessionId, title) => setRenameTarget({ sessionId, title })}
          lifecycleEnabled={lifecycle.enabled}
          onLifecycleState={changeLifecycle}
          onPickSnoozeTime={setSnoozeTarget}
          taskCompletion={taskCompletion}
        />
      )}
    </>
  )
})
