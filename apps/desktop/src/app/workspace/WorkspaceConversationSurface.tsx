// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { clsx } from 'clsx'

import { BergaCompanionPanel } from '../../mexerica/berga/BergaCompanion'
import { PanelErrorBoundary } from '../../mexerica/error-recovery/PanelErrorBoundary'
import { UsageSpikeHost } from '../../mexerica/usage-spike/UsageSpikeHost'

import { BotTaskMode } from './BotTaskMode'
import { WorkspaceDockPanels } from './WorkspaceDockPanels'
import { WorkspaceMainPage } from './WorkspaceMainPage'
import { useWorkspacePane } from './WorkspacePaneContext'
import { WorkspaceSessionPane } from './WorkspaceSessionPane'

import type { WorkspaceController } from './useWorkspaceController'
import type { UserInfo } from '../../types'

/**
 * The conversation column, or the management page in its place, with the dock
 * beside either. Temporary Bot work covers the column; the dock stays usable.
 */
export function WorkspaceConversationSurface({
  ws,
  user,
}: {
  ws: WorkspaceController
  user: UserInfo
}) {
  const paneActive = useWorkspacePane()?.active ?? true
  const { taskSessionId } = ws
  const { openTask } = ws.workspaceActions
  const taskOpen = Boolean(taskSessionId) && !ws.mainPageOpen

  return (
    <div className="berga-workspace relative flex flex-1 min-h-0 min-w-0 overflow-hidden">
      {ws.scope?.teamId && paneActive && (
        <UsageSpikeHost teamId={ws.scope.teamId} onOpenConversation={ws.openConversationInNewTab} />
      )}
      {/* Anchor the dock toggle to the main area, clear of the companion controls. */}
      <div className="relative flex min-h-0 min-w-0 flex-1">
        <div className="relative flex flex-1 min-h-0 min-w-0 overflow-hidden">
          <div
            className={clsx('min-h-0 min-w-0 flex-1', ws.mainPageTab ? 'hidden' : 'flex')}
            inert={taskOpen}
          >
            <PanelErrorBoundary
              panel="chat"
              resetKey={`${ws.scope?.teamId ?? ''}:${ws.selectedSessionId ?? ''}`}
            >
              <WorkspaceSessionPane
                ws={ws}
                user={user}
                workspaceExpanded={ws.workspaceDockExpanded || ws.mainPageOpen}
                onOpenTask={openTask}
              />
            </PanelErrorBoundary>
          </div>
          {ws.mainPageTab && (
            <PanelErrorBoundary
              panel="main-page"
              resetKey={`${ws.mainPageTab.id}:${ws.mainPageTab.active}:${String(ws.mainPageTab.refreshKey)}`}
            >
              <WorkspaceMainPage key={ws.mainPageTab.id} ws={ws} user={user} tab={ws.mainPageTab} />
            </PanelErrorBoundary>
          )}
          {taskOpen && taskSessionId && ws.scope?.teamId && (
            <PanelErrorBoundary
              panel="bot-task"
              resetKey={`${ws.scope.teamId}:${taskSessionId}`}
              onClose={() => openTask(null)}
            >
              <BotTaskMode
                ws={ws}
                user={user}
                teamId={ws.scope.teamId}
                sessionId={taskSessionId}
                onSessionChange={openTask}
                onBack={() => openTask(null)}
              />
            </PanelErrorBoundary>
          )}
        </div>
        <PanelErrorBoundary
          panel="dock"
          variant={ws.dockOpen ? 'panel' : 'silent'}
          resetKey={`${ws.scope?.teamId ?? ''}:${String(ws.dockOpen)}:${ws.activeTabId ?? ''}`}
        >
          <WorkspaceDockPanels ws={ws} user={user} />
        </PanelErrorBoundary>
      </div>
      {ws.companion?.visible && ws.scope?.teamId && (
        <PanelErrorBoundary panel="chat" resetKey={ws.scope.teamId} onClose={ws.companion.close}>
          <BergaCompanionPanel key={ws.scope.teamId} ws={ws} user={user} teamId={ws.scope.teamId} />
        </PanelErrorBoundary>
      )}
    </div>
  )
}
