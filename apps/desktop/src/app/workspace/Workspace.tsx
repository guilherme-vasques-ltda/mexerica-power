// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { clsx } from 'clsx'
import { useEffect } from 'react'

import { ChatLinkMenuContext } from '../../components/agent/chatLinkMenuContext'
import { PortForwardBottomBar } from '../../components/PortForwardBottomBar'
import { NoTeamSidebar } from '../../components/sidebar/NoTeamSidebar'
import { setSidebarMode } from '../../components/sidebar/sidebarModeStore'
import { TeamInvitationsTakeover } from '../../components/TeamInvitationsPanel'
import { t } from '../../i18n'
import { recordSessionVisit } from '../../lib/sessionHistory'
import { NotificationTargetHost } from '../../mexerica/notification-target/NotificationTargetHost'
import { PanelErrorBoundary } from '../../mexerica/error-recovery/PanelErrorBoundary'
import { useHasTopBar } from '../../mexerica/shell/useTopBar'

import { ActivePaneSidebar } from './SidebarSlotHost'
import { usePaletteCommand } from './usePaletteCommand'
import { useWorkspaceController } from './useWorkspaceController'
import { useWorkspaceTabMigrations } from './useWorkspaceTabMigrations'
import { useEarlyTeams } from './useWorkspaceTeams'
import { WorkspaceBindDialogs } from './WorkspaceBindDialogs'
import { WorkspaceConversationSurface } from './WorkspaceConversationSurface'
import {
  LazyConfettiBurst,
  LazyCreateOrJoinTeamView,
  LazyOnboardingFlow,
  LazyShortcutsHelpModal,
  LazyUnknownTeamGate,
  LazyWorkspaceSettings,
} from './WorkspaceLazyOverlays'
import { useWorkspacePane } from './WorkspacePaneContext'
import { WorkspaceSearch } from './WorkspaceSearch'
import { WorkspaceSplits } from './WorkspaceSplits'

import type { WorkspaceProps } from './workspaceProps'

export function Workspace(props: WorkspaceProps) {
  return <WorkspaceSplits {...useEarlyTeams(props)} Pane={IsolatedWorkspacePane} />
}

function IsolatedWorkspacePane(props: WorkspaceProps) {
  return (
    <PanelErrorBoundary panel="split-pane" resetKey={useWorkspacePane()?.paneId ?? 'primary'}>
      <WorkspacePane {...props} />
    </PanelErrorBoundary>
  )
}

function WorkspacePane({ user, onLogout, onUserUpdated }: WorkspaceProps) {
  const pane = useWorkspacePane()
  // Under the window's top bar nothing here doubles as the title bar.
  const topBar = useHasTopBar()
  const ws = useWorkspaceController({ user, onLogout, onUserUpdated })

  useWorkspaceTabMigrations(ws)
  const runPaletteCommand = usePaletteCommand(ws)
  const {
    teams,
    pendingInvitations,
    tabs,
    error,
    createOrJoinOpen,
    setCreateOrJoinOpen,
    settingsOpen,
    shortcutsHelpOpen,
    setShortcutsHelpOpen,
    scope,
    teamsLoading,
    backendUnreachable,
    teamsLoaded,
    onboardingDecided,
    onboardingActive,
    onboardingForced,
    onboardingNonce,
    landingCelebration,
    setLandingCelebration,
    loadTeams,
    joinDiscoverableTeam,
    acceptInvitation,
    rejectInvitation,
    openConversationInNewTab,
    switchTeam,
    invitationTakeoverOpen,
    takeoverInvitations,
    closeInvitationTakeover,
    continueInvitationTakeover,
    createWorkspaceForOnboarding,
    finishOnboarding,
    closeOnboarding,
    openCreateTeam,
    createTeamAndEnter,
    handleLogout,
  } = ws

  useEffect(() => {
    if (scope?.teamId && ws.selectedSessionId && !ws.mainPageOpen && (pane?.active ?? true)) {
      recordSessionVisit(user.id, scope.teamId, ws.selectedSessionId)
    }
  }, [user.id, scope?.teamId, ws.selectedSessionId, ws.mainPageOpen, pane?.active])

  const searchBlocked =
    settingsOpen || createOrJoinOpen || invitationTakeoverOpen || onboardingActive || !scope
  const { setSessionSearchOpen } = ws

  useEffect(() => {
    if ((pane?.active ?? true) && searchBlocked) setSessionSearchOpen(false)
  }, [pane?.active, searchBlocked, setSessionSearchOpen])

  const searchShown =
    ws.sessionSearchOpen &&
    !settingsOpen &&
    !createOrJoinOpen &&
    !invitationTakeoverOpen &&
    (pane?.active ?? true)

  // Full-screen "Create or join team" page (workspace picker). Rendered in the
  // no-scope shell too, where the picker's entry is also reachable.
  const createOrJoinOverlay = createOrJoinOpen ? (
    <LazyCreateOrJoinTeamView
      user={user}
      onClose={() => setCreateOrJoinOpen(false)}
      onJoin={joinDiscoverableTeam}
      onCreate={createTeamAndEnter}
    />
  ) : null

  // Onboarding takes over the whole window. It renders before the no-scope
  // empty shell so a brand-new user sees the guided flow instead of the bare
  // "no teams" error, and before the main shell so a dev-forced session covers
  // the app entirely.
  if (onboardingActive) {
    return (
      <LazyOnboardingFlow
        key={`onboarding-${String(onboardingNonce)}`}
        user={user}
        dismissable={onboardingForced}
        onClose={closeOnboarding}
        onCreateWorkspace={createWorkspaceForOnboarding}
        pendingInvitations={pendingInvitations}
        onAcceptInvitation={acceptInvitation}
        onJoinDiscoverableTeam={joinDiscoverableTeam}
        onLogout={handleLogout}
        onFinish={(teamId, channelId) => {
          finishOnboarding(teamId)
          // The first Bot's chat, on the Bots page, as iOS lands after its tour.
          if (teamId) setSidebarMode(teamId, 0)
          if (teamId && channelId) openConversationInNewTab(channelId, teamId)
        }}
      />
    )
  }

  // Until both lists have loaded we don't know whether this account enters
  // onboarding, so hold a blank splash in the onboarding surface: a new user's
  // first screen is then the consent notice, not a flash of the empty shell.
  if (!scope && !onboardingDecided && !error && !backendUnreachable) {
    return (
      <div className="fixed inset-0 z-40 sidebar-surface" aria-busy="true">
        <div className="titlebar-drag absolute inset-x-0 top-0 h-11" aria-hidden="true" />
      </div>
    )
  }

  if (!scope) {
    return (
      <div className="flex h-full text-main overflow-hidden">
        <PanelErrorBoundary
          panel="sidebar"
          variant="compact"
          className="w-[240px]"
          resetKey={user.id}
        >
          <NoTeamSidebar
            user={user}
            onLogout={handleLogout}
            loading={!teamsLoaded && !error}
            onCreateTeam={openCreateTeam}
            pendingInvitations={pendingInvitations}
            onAcceptInvitation={acceptInvitation}
            onRejectInvitation={rejectInvitation}
          />
        </PanelErrorBoundary>
        <main
          className={`flex min-w-0 flex-1 flex-col ${topBar ? 'workspace-content-surface' : 'bg-main'}`}
        >
          {!topBar && <div className="titlebar-drag h-[44px] flex-shrink-0" />}
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-tertiary text-[13px]">
            {backendUnreachable ? (
              <>
                <div className="w-6 h-6 rounded-full border-2 border-line-control border-t-action-primary animate-spin" />
                <div className="max-w-md text-center">{t('Connecting…')}</div>
              </>
            ) : error ? (
              <>
                <div className="text-error max-w-md text-center">{error}</div>
                <button
                  onClick={() => void loadTeams()}
                  disabled={teamsLoading}
                  className="px-3 py-1.5 rounded-md bg-surface-sunken hover:bg-surface-hover text-main text-[12.5px] disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {teamsLoading ? t('Retrying…') : t('Retry')}
                </button>
              </>
            ) : pendingInvitations.length > 0 ? (
              <div className="max-w-md text-center">
                {t('Accept a team invitation from the sidebar to get started.')}
              </div>
            ) : (
              t('Loading teams…')
            )}
          </div>
        </main>
        {createOrJoinOverlay}
      </div>
    )
  }

  // Shared by the main-shell return below. Not rendered in the onboarding /
  // login / no-scope branches (onboarding hosts its own copy of the
  // invitation flow).
  const invitationTakeover = invitationTakeoverOpen ? (
    <PanelErrorBoundary
      panel="team-invitations"
      variant="modal"
      resetKey={takeoverInvitations.length}
      onClose={closeInvitationTakeover}
    >
      <TeamInvitationsTakeover
        invitations={takeoverInvitations}
        onAcceptInvitation={acceptInvitation}
        onRejectInvitation={rejectInvitation}
        onClose={closeInvitationTakeover}
        onContinue={continueInvitationTakeover}
      />
    </PanelErrorBoundary>
  ) : null

  // Any tab — not just the active one — scoped to a team this account isn't a
  // member of stops the whole app. Per-tab degradation is what let a workspace
  // with a broken tab keep looking usable: switching away hid it, while the
  // broken tab's own pages failed request by request and its chat list
  // answered with whatever the backend could still scope. One team per
  // workspace is the design; a tab that can't name its team breaks it.
  const hasUnknownTeamTab =
    teamsLoaded && tabs.some((tab) => !teams.some((team) => team.id === tab.scope.teamId))

  if (hasUnknownTeamTab) {
    return (
      <>
        <LazyUnknownTeamGate
          teams={teams}
          reloading={teamsLoading}
          onReload={() => void loadTeams()}
          onSwitchTeam={switchTeam}
          onSignOut={handleLogout}
        />
        {invitationTakeover}
      </>
    )
  }

  return (
    <ChatLinkMenuContext.Provider value={ws.chatLinkMenuActions}>
      <div
        className={clsx(
          'flex h-full flex-col text-main overflow-hidden',
          // While the settings overlay is open, take the whole app
          // shell out of the layout tree — but keep it mounted, so a composer
          // draft survives opening Settings. Electron's
          // `-webkit-app-region: no-drag` regions (e.g. the tab bar) otherwise
          // punch through the overlay regardless of z-index and break dragging
          // on the overlay's titlebar strip.
          settingsOpen && 'hidden',
        )}
      >
        <div className="relative flex min-h-0 flex-1">
          {pane?.active ? <ActivePaneSidebar pane={pane} ws={ws} user={user} /> : null}
          <div className="flex-1 flex flex-col min-w-0">
            <WorkspaceConversationSurface ws={ws} user={user} />
          </div>
        </div>
        <PanelErrorBoundary panel="port-forward" variant="compact">
          <PortForwardBottomBar />
        </PanelErrorBoundary>
        <WorkspaceBindDialogs ws={ws} />
      </div>
      <LazyWorkspaceSettings ws={ws} user={user} onUserUpdated={onUserUpdated} />
      <NotificationTargetHost />
      <WorkspaceSearch ws={ws} userId={user.id} shown={searchShown} onCommand={runPaletteCommand} />
      <LazyShortcutsHelpModal
        open={shortcutsHelpOpen}
        onClose={() => setShortcutsHelpOpen(false)}
      />
      {createOrJoinOverlay}
      {invitationTakeover}
      {/* Play a new-workspace celebration once. */}
      {landingCelebration && <LazyConfettiBurst onDone={() => setLandingCelebration(false)} />}
    </ChatLinkMenuContext.Provider>
  )
}
