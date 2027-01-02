// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { clsx } from 'clsx'
import { useEffect, useState } from 'react'

import { useBotChatAwaited } from '../../components/channels/botChannel'
import { useIsChannel } from '../../components/channels/channelKind'
import { ChannelPane } from '../../components/channels/ChannelPane'
import { usePrefetchRecentChannels } from '../../components/channels/useChannel'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { useSidebarMode } from '../../components/sidebar/useSidebarMode'
import { recordSessionVisit } from '../../lib/sessionHistory'
import { useHideAgainOnChange } from '../../mexerica/broadcast-mode/privateMediaStore'
import { ConversationOnScreen } from '../../mexerica/favorite-panel/onScreen'
import { SpecialistDraft } from '../../mexerica/specialist-choice/draft-context'

import { CORNER_TITLEBAR_CLASS, CornerSidebarToggle } from './CornerSidebarToggle'
import { SplitPaneCloseButton } from './PaneCloseButton'
import { PaneGrip } from './PaneGrip'
import { retainSessionViews } from './retainedSessionViews'
import { WorkspaceAgentPane } from './WorkspaceAgentPane'
import { WorkspaceBotsStart } from './WorkspaceBotsStart'
import { useWorkspacePane } from './WorkspacePaneContext'

import type { RetainedSessionViews } from './retainedSessionViews'
import type { WorkspaceController } from './useWorkspaceController'
import type { UserInfo } from '../../types'

type SessionPaneProps = {
  ws: WorkspaceController
  user: UserInfo
  workspaceExpanded?: boolean
  onOpenTask?: (sessionId: string) => void
}

/** The open session: a channel's own view, or the agent's session as before. */
export function WorkspaceSessionPane(props: SessionPaneProps) {
  const teamId = props.ws.scope?.teamId

  return teamId ? <TeamSessionPane {...props} teamId={teamId} /> : null
}

function TeamSessionPane({
  ws,
  teamId,
  user,
  workspaceExpanded = false,
  onOpenTask,
}: SessionPaneProps & { teamId: string }) {
  const bots = useAgentSessions(teamId)
  const firstBot =
    bots.data !== undefined &&
    !bots.data.some((row) => row.avatar && !row.berga && row.kind !== 'channel')

  usePrefetchRecentChannels(teamId, bots.data)
  const sessionId = ws.selectedSessionId

  useHideAgainOnChange(user.id, teamId, sessionId)
  const channel = useIsChannel(teamId, sessionId)
  const pane = useWorkspacePane()
  const cornerPane = pane?.cornerPane ?? false
  const active = pane?.active ?? true

  useEffect(() => {
    if (sessionId && channel === true && !ws.mainPageOpen && active)
      recordSessionVisit(user.id, teamId, sessionId)
  }, [active, channel, sessionId, teamId, user.id, ws.mainPageOpen])

  const [retained, setRetained] = useState<RetainedSessionViews>({ teamId })
  const views = retainSessionViews(retained, {
    teamId,
    sessionId,
    channel,
    readOnly: ws.selectedSessionReadOnly,
  })

  if (views !== retained) setRetained(views)
  // Mexerica: until a Bot's chat arrives, nothing typed may reach the conversation left on screen.
  // Another one the person picks meanwhile takes text as usual.
  const awaited = useBotChatAwaited()
  const [held, setHeld] = useState<{ sessionId: typeof sessionId }>()

  if (awaited !== Boolean(held)) setHeld(awaited ? { sessionId } : undefined)
  const holding = awaited && active && held?.sessionId === sessionId
  const [mode] = useSidebarMode(teamId, sessionId)
  const botsStart = mode === 0 && !sessionId && !ws.mainPageOpen
  const agentVisible = channel === false && !botsStart
  const channelVisible = channel === true

  return (
    <SpecialistDraft.Provider value={ws.openConversationWithDraft}>
      <div className="contents" inert={holding}>
        <WorkspaceBotsStart
          key={teamId}
          visible={botsStart}
          loaded={bots.data !== undefined}
          firstBot={firstBot}
          teamId={teamId}
          onOpen={(id) => ws.workspaceActions.selectSession(id, { teamId })}
        />
        {views.agent && (
          <ConversationOnScreen.Provider value={agentVisible}>
            <WorkspaceAgentPane
              ws={{
                ...ws,
                selectedSessionId: views.agent.sessionId,
                selectedSessionReadOnly: views.agent.readOnly,
              }}
              teamId={teamId}
              user={user}
              workspaceExpanded={workspaceExpanded}
              foreground={agentVisible}
            />
          </ConversationOnScreen.Provider>
        )}
        {views.channelId && (
          <main
            data-workspace-focus-surface="session"
            inert={workspaceExpanded || !channelVisible}
            className={clsx(
              'workspace-content-surface min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
              ws.dockOpen && 'workspace-content-surface--leading',
              workspaceExpanded && 'workspace-content-surface--collapsed',
              ws.mainPageOpen || !channelVisible ? 'hidden' : 'flex',
            )}
          >
            <ConversationOnScreen.Provider value={channelVisible}>
              <ChannelPane
                key={`${teamId}:${views.channelId}`}
                teamId={teamId}
                channelId={views.channelId}
                visible={channelVisible && !ws.mainPageOpen && !workspaceExpanded}
                incognitoForeground={!ws.settingsOpen}
                user={user}
                dockOpen={ws.dockOpen}
                grip={
                  // A Bot's chat in a split closes like a task's: the pane's close, then its grip.
                  <>
                    <SplitPaneCloseButton />
                    <PaneGrip />
                  </>
                }
                titlebarLeading={<CornerSidebarToggle />}
                titlebarClassName={cornerPane ? CORNER_TITLEBAR_CLASS : undefined}
                onOpenTask={onOpenTask}
                onOpenSession={(agentId) => ws.workspaceActions.selectSession(agentId, { teamId })}
                onOpenNuphosLink={ws.stableOpenNuphosLinkFromChat}
                onOpenAgentSettings={() => ws.openSettingsSection('workspace.computers')}
              />
            </ConversationOnScreen.Provider>
          </main>
        )}
        {channel === undefined && <div className="min-w-0 flex-1" />}
      </div>
    </SpecialistDraft.Provider>
  )
}
