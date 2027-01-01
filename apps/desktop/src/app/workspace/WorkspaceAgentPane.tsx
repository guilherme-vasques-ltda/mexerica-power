// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { clsx } from 'clsx'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { AgentPanel } from '../../components/agent/AgentPanel'
import { EditableConversationTitle } from '../../components/agent/panel/ConversationTitleEditor'
import { SessionHeaderMenu } from '../../components/agent/SessionHeaderMenu'
import { SessionParticipants } from '../../components/agent/SessionParticipants'
import { SessionTitlebarResources } from '../../components/agent/SessionTitlebarResources'
import { ChatSummaryPanel } from '../../components/agent/summary/ChatSummaryPanel'
import { ChatSummaryToggle } from '../../components/agent/summary/ChatSummaryToggle'
import { useOpenQuestions } from '../../components/agent/summary/useOpenQuestions'
import { useSessionInputRequests } from '../../components/agent/summary/useSessionInputRequests'
import { HeaderEdge } from '../../components/ui/header-edge'
import { t } from '../../i18n'
import { setChatSummaryDocked } from '../../lib/chatSummaryPanel'
import { hasCloudOnboardingBinding } from '../../lib/connectorCategories'
import { recordSessionVisit } from '../../lib/sessionHistory'
import { ReturnReminderTrigger } from '../../mexerica/return-reminder/ReturnReminderTrigger'
import { ActivityDetailMenu } from '../../mexerica/activity-detail/ActivityDetailMenu'
import { BergaHeaderMenu } from '../../mexerica/berga/screen/BergaHeaderMenu'
import { BergaScreenContext } from '../../mexerica/berga/screen/context'
import { useBergaScreen } from '../../mexerica/berga/screen/preference'
import { BergaFace, bergaSummary, bergaTitle } from '../../mexerica/berga/summary'
import { TowerSidePanel, TowerToggle } from '../../mexerica/berga/TowerSide'
import { BotTopicStrip } from '../../mexerica/bot-topics/BotTopicStrip'
import { InterviewMenuItem } from '../../mexerica/bot-interview/InterviewEntry'
import { TopicHeadingBot } from '../../mexerica/bot-topics/TopicHeadingBot'
import { useBotTopicOf } from '../../mexerica/bot-topics/topicOf'
import { useBotTopicName } from '../../mexerica/bot-topics/topics'
import { useTopicInputRequests } from '../../mexerica/bot-topics/useTopicInputRequests'
import { ChatSummaryButton } from '../../mexerica/chat-summary/ChatSummaryButton'
import { IncognitoSidePanel, IncognitoToggle } from '../../mexerica/private-room/Incognito'
import { ProjectCommandsDock } from '../../mexerica/project-workspaces/commands-dock.ts'

import { CORNER_TITLEBAR_CLASS, CornerSidebarToggle } from './CornerSidebarToggle'
import { PaneCloseButton } from './PaneCloseButton'
import { PaneGrip } from './PaneGrip'
import { PaneMenu } from './PaneMenu'
import { SessionFindBar } from './SessionFindBar'
import { useTitlebarFit } from './titlebarFit'
import { useConversationProject } from './useConversationProject.tsx'
import { useOwnPaneSummary } from './usePaneSummary'
import { useSessionHeading } from './useSessionHeading'
import { usePaneId, useWorkspacePane } from './WorkspacePaneContext'

import type { JournalChatTarget } from '../../lib/journalEvent'
import type { UserInfo } from '../../types'
import type { WorkspaceController } from './useWorkspaceController'

export function WorkspaceAgentPane({
  ws,
  teamId,
  user,
  workspaceExpanded = false,
  foreground = true,
}: {
  ws: WorkspaceController
  teamId: string
  user: UserInfo
  workspaceExpanded?: boolean
  foreground?: boolean
}) {
  const pane = useWorkspacePane()
  const paneId = usePaneId()
  const paneActive = pane?.active ?? true
  const paneInFront = foreground && paneActive && !ws.mainPageOpen
  const {
    accounts,
    activeKubeContext,
    activePageUrl,
    dockOpen,
    agentSidebarPendingFork,
    agentSidebarPendingImport,
    auditChatLocate,
    clearAgentSidebarPendingFork,
    consumeChatPrompt,
    currentTeam,
    firstRunDevForced,
    openSettingsSection,
    pendingChatPrompt,
    setAgentSidebarPendingImport,
    setAuditChatLocate,
    selectedSessionId,
    selectedSessionReadOnly,
    setAgentSidebarPendingFork,
    workspaceActions,
    stableOpenNuphosLinkFromChat,
    stableOpenSessionResource,
  } = ws
  const { currentHeading, handleTitleChange } = useSessionHeading(selectedSessionId)
  const { open: summaryOpen } = useOwnPaneSummary(selectedSessionId)

  useEffect(() => setChatSummaryDocked(paneId, dockOpen), [paneId, dockOpen])
  const { berga, ...project } = useConversationProject({ ws, teamId, paneInFront })
  const savedSessionId = currentHeading.saved ? selectedSessionId : null
  const bergaScreen = useBergaScreen(teamId, user.id)

  useEffect(() => {
    if (paneInFront && savedSessionId) recordSessionVisit(user.id, teamId, savedSessionId)
  }, [paneInFront, savedSessionId, teamId, user.id])

  // Mexerica (MEP-1539): a blank conversation with a Bot shows the Bot's strip and its own name. It
  // is private and runs as the Bot: no people, sharing or task menu; renamed by its title.
  const topicBot = useBotTopicOf(berga ? null : savedSessionId)
  const topicName = useBotTopicName(teamId, topicBot, savedSessionId)
  const [renamingSessionId, setRenamingSessionId] = useState<string | null>(null)
  const listedQueue = useSessionInputRequests(savedSessionId, teamId)
  const inputQueue = useTopicInputRequests(teamId, savedSessionId, topicBot) ?? listedQueue
  const openQuestions = useOpenQuestions(savedSessionId, inputQueue)
  const unbound =
    firstRunDevForced || (accounts !== undefined && !hasCloudOnboardingBinding(accounts))
  const runtimeUrlRef = useRef<string | undefined>(activePageUrl)
  const runtimeKubeContextRef = useRef<string | null | undefined>(activeKubeContext)

  useLayoutEffect(() => {
    runtimeUrlRef.current = activePageUrl
    runtimeKubeContextRef.current = activeKubeContext
  }, [activeKubeContext, activePageUrl])
  const handleSessionChange = useCallback(
    (sessionId: string | null, unshown?: string) => {
      if (!foreground) return
      if (!unshown) return workspaceActions.selectSession(sessionId, { keepMainPage: true })
      workspaceActions.forgetSession(unshown)
    },
    [workspaceActions, foreground],
  )
  const openDockTab = useCallback(
    (tabId: string) => {
      workspaceActions.activateTab(tabId)
      workspaceActions.setDockOpen(true)
    },
    [workspaceActions],
  )
  const handleOpenAgentSettings = useCallback(
    () => openSettingsSection('workspace.computers'),
    [openSettingsSection],
  )
  const handleImportConsumed = useCallback(
    () => setAgentSidebarPendingImport(null),
    [setAgentSidebarPendingImport],
  )
  const handleLocateConsumed = useCallback(() => setAuditChatLocate(null), [setAuditChatLocate])
  const handleOpenRequest = useCallback(
    (sessionId: string, target?: JournalChatTarget) => {
      workspaceActions.selectSession(sessionId, { keepMainPage: true })
      setAuditChatLocate(target ? { sessionId, target } : null)
    },
    [setAuditChatLocate, workspaceActions],
  )
  const transcriptRef = useRef<HTMLDivElement>(null)
  const headerMenuRef = useRef<HTMLButtonElement>(null)
  // Berga's new screen keeps one menu in the header: every other button becomes a row of it.
  const oneMenu = Boolean(berga) && bergaScreen
  const menuAnchor = oneMenu ? headerMenuRef : undefined
  const [titlebarRef, { compact, tight }] = useTitlebarFit()

  const mayRename = currentHeading.canRename === true
  const tower = berga && (
    <TowerSidePanel
      teamId={teamId}
      userId={user.id}
      summaryOpen={summaryOpen}
      onOpenConversation={handleSessionChange}
      onOpenAdjustment={
        paneInFront && !workspaceExpanded && !ws.settingsOpen
          ? ws.openConversationWithDraft
          : undefined
      }
    />
  )

  return (
    <main
      data-workspace-focus-surface="session"
      // An expanded dock shrinks this column to zero width rather than removing
      // it, so the dock's width transition slides over it.
      inert={workspaceExpanded || !foreground}
      className={clsx(
        'relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden workspace-content-surface',
        dockOpen && 'workspace-content-surface--leading',
        workspaceExpanded && 'workspace-content-surface--collapsed',
        ws.mainPageOpen || !foreground ? 'hidden' : 'flex',
      )}
    >
      <div
        className={clsx(
          'workspace-session-body min-h-0 w-full flex-1',
          // Berga's new screen: the tower's column runs the full height, beside the header.
          oneMenu
            ? 'grid grid-cols-[minmax(0,1fr)_auto] grid-rows-[auto_auto_minmax(0,1fr)]'
            : 'flex flex-col',
        )}
      >
        <div
          ref={titlebarRef}
          className={clsx(
            'workspace-agent-titlebar sheet-titlebar-row relative flex flex-shrink-0 items-center pl-3',
            pane?.cornerPane && CORNER_TITLEBAR_CLASS,
            // The viewport-anchored dock toggle (see `.workspace-dock-toggle`)
            // sits over this header only while the dock is closed; once it is
            // open the toggle rides the dock's own tab strip instead.
            dockOpen
              ? 'pr-3'
              : oneMenu
                ? 'pr-[calc(var(--caption-reserve)+0.75rem)]'
                : 'pr-[var(--dock-toggle-pad)]',
          )}
        >
          <CornerSidebarToggle />
          {/* Drag area sits beside Share (no no-drag hole); it clips so chips never cover Share. */}
          <div
            key={`heading-${selectedSessionId ?? 'home'}`}
            className="titlebar-drag flex min-w-0 flex-1 self-stretch items-center gap-2 overflow-hidden text-[13px] font-medium text-secondary"
          >
            {berga && (!oneMenu || pane?.sidebarCollapsed) && <BergaFace />}
            {topicBot && <TopicHeadingBot teamId={teamId} bot={topicBot} />}
            {selectedSessionId && !berga && !topicBot && (
              <AgentAvatar
                agentId={selectedSessionId}
                provider={currentHeading.runtime}
                runtimeId={currentHeading.runtimeId}
                face={false}
                animated
              />
            )}
            {/* In a topic the title is where the person is, as strong as a group chat's name. */}
            <span
              className={clsx(
                topicBot ? 'flex min-w-0 text-main' : 'contents',
                oneMenu && !pane?.sidebarCollapsed && '!hidden',
              )}
            >
              <EditableConversationTitle
                key={`title-${selectedSessionId ?? 'home'}`}
                sessionId={selectedSessionId}
                teamId={teamId}
                title={
                  selectedSessionId
                    ? (topicName ?? bergaTitle(berga, currentHeading.title))
                    : t('New Task')
                }
                canRename={mayRename}
                editing={renamingSessionId === selectedSessionId}
                onEditingChange={(editing) =>
                  setRenamingSessionId((current) =>
                    editing ? selectedSessionId : current === selectedSessionId ? null : current,
                  )
                }
              />
            </span>
            {!berga && project.badge}
            {savedSessionId && !berga && (
              <SessionTitlebarResources
                key={`resources-${savedSessionId}`}
                sessionId={savedSessionId}
                teamId={teamId}
                onOpen={stableOpenSessionResource}
                onOpenTab={openDockTab}
              />
            )}
          </div>
          {savedSessionId && !berga && !topicBot && (
            <SessionParticipants
              key={savedSessionId}
              sessionId={savedSessionId}
              teamId={teamId}
              currentUserId={user.id}
              canManage={mayRename}
              compact={compact}
              onOpenComputers={() => openSettingsSection('workspace.computers')}
            />
          )}
          {savedSessionId && (
            <ChatSummaryButton
              teamId={teamId}
              sessionId={savedSessionId}
              kind="agent"
              visible={foreground && !ws.mainPageOpen && !workspaceExpanded}
              menuAnchor={menuAnchor}
            />
          )}
          {savedSessionId &&
            paneInFront &&
            !selectedSessionReadOnly &&
            !workspaceExpanded &&
            !ws.mainPageOpen && (
              <ReturnReminderTrigger
                key={JSON.stringify([user.id, teamId, savedSessionId])}
                scope={{ userId: user.id, teamId, sessionId: savedSessionId }}
                inMenu={oneMenu}
              />
            )}
          {selectedSessionId && !oneMenu && <ActivityDetailMenu />}
          {savedSessionId && !berga && !topicBot && (
            <SessionHeaderMenu
              key={`menu-${savedSessionId}`}
              sessionId={savedSessionId}
              teamId={teamId}
              title={currentHeading.title}
              canRename={mayRename}
              canArchive={currentHeading.canArchive === true}
              watching={currentHeading.watching}
              shortcutsActive={paneInFront && ws.chatShortcutsLive && !workspaceExpanded}
              onRename={() => setRenamingSessionId(savedSessionId)}
              onFork={() => setAgentSidebarPendingFork(savedSessionId)}
              canFork={!selectedSessionReadOnly && !project.managed}
              projectMenu={
                <>
                  {mayRename && (
                    <InterviewMenuItem
                      teamId={teamId}
                      sessionId={savedSessionId}
                      name={currentHeading.title}
                    />
                  )}
                  {project.menu}
                </>
              }
              onClosePane={pane?.split ? pane.closePane : undefined}
              summaryInMenu={tight}
            />
          )}
          {(!savedSessionId || berga || topicBot) && !oneMenu && pane?.split && (
            <PaneMenu onClosePane={pane.closePane} />
          )}
          {berga && savedSessionId && <IncognitoToggle bot={savedSessionId} inMenu={oneMenu} />}
          {berga && <TowerToggle teamId={teamId} userId={user.id} />}
          {savedSessionId && (
            <ChatSummaryToggle
              active={paneInFront}
              hidden={tight || oneMenu}
              pendingCount={inputQueue.requests.length}
              sessionId={savedSessionId}
            />
          )}
          {!oneMenu && pane?.split && <PaneCloseButton onClosePane={pane.closePane} />}
          {oneMenu && (
            <BergaHeaderMenu
              anchor={headerMenuRef}
              sessionId={savedSessionId}
              pendingCount={inputQueue.requests.length}
              activity={Boolean(selectedSessionId)}
              dockOpen={dockOpen}
              dockInMenu={foreground && !ws.mainPageOpen}
              onToggleDock={workspaceActions.toggleDock}
              onClosePane={pane?.split ? pane.closePane : undefined}
            />
          )}
          {/* The rest of the header moves the window, so a pane moves by its grip. Electron cuts
            no-drag holes in page order, so the grip comes after the drag area it sits over. */}
          <PaneGrip label={currentHeading.title} />
        </div>
        {topicBot && savedSessionId && (
          <BotTopicStrip
            teamId={teamId}
            bot={topicBot}
            current={savedSessionId}
            onOpen={handleSessionChange}
          />
        )}
        <SessionFindBar
          key={selectedSessionId ?? 'home'}
          rootRef={transcriptRef}
          active={paneInFront && !workspaceExpanded}
        />
        <HeaderEdge
          className={clsx(
            '@container relative flex min-h-0 min-w-0 flex-1',
            oneMenu && 'col-start-1 row-start-3',
          )}
        >
          <div ref={transcriptRef} className="flex min-h-0 min-w-0 flex-1">
            <BergaScreenContext.Provider value={oneMenu}>
              <ProjectCommandsDock.Provider value={project.openCommands}>
                <AgentPanel
                  key={`agent-main-${teamId}`}
                  variant="page"
                  open={!workspaceExpanded && foreground}
                  userName={user.name}
                  runtimeUrlRef={runtimeUrlRef}
                  teamId={teamId}
                  isTeamAdmin={currentTeam?.role === 'ADMINISTRATOR'}
                  runtimeKubeContextRef={runtimeKubeContextRef}
                  unbound={unbound}
                  autoFocusComposer={paneInFront && !dockOpen}
                  // A pane in the background that opens a chat must not take the keyboard.
                  focusComposerOnOpen={paneInFront}
                  newChatRequest={ws.newChatRequest}
                  newChatDraftId={paneId}
                  sessionId={selectedSessionId}
                  sessionReadOnly={selectedSessionReadOnly}
                  openQuestions={openQuestions}
                  onSessionChange={handleSessionChange}
                  onOpenNuphosLink={stableOpenNuphosLinkFromChat}
                  onOpenAgentSettings={handleOpenAgentSettings}
                  pendingImport={foreground ? agentSidebarPendingImport : null}
                  onImportConsumed={handleImportConsumed}
                  pendingForkSessionId={foreground ? agentSidebarPendingFork : null}
                  onForkConsumed={clearAgentSidebarPendingFork}
                  pendingLocate={foreground ? auditChatLocate : null}
                  onLocateConsumed={handleLocateConsumed}
                  pendingPrompt={foreground ? pendingChatPrompt : null}
                  onPromptConsumed={consumeChatPrompt}
                  onTitleChange={handleTitleChange}
                />
              </ProjectCommandsDock.Provider>
            </BergaScreenContext.Provider>
          </div>
          {berga && savedSessionId && (
            <IncognitoSidePanel
              teamId={teamId}
              bot={savedSessionId}
              conversationId={savedSessionId}
              foreground={paneInFront && !workspaceExpanded && !ws.settingsOpen}
            />
          )}
          {!oneMenu && tower}
          {savedSessionId && (
            <ChatSummaryPanel
              key={savedSessionId}
              open={summaryOpen}
              sessionId={savedSessionId}
              teamId={teamId}
              onOpenLink={stableOpenSessionResource}
              onOpenSession={handleSessionChange}
              onOpenRequest={handleOpenRequest}
              requests={inputQueue.requests}
              requestsLoaded={inputQueue.loaded}
              requestsFailed={inputQueue.failed}
              {...(berga && bergaSummary(teamId, savedSessionId, user, handleSessionChange))}
            />
          )}
        </HeaderEdge>
        {oneMenu && tower}
      </div>
    </main>
  )
}
