import { clsx } from 'clsx'
import { useState } from 'react'

import { PanelErrorBoundary } from '../../mexerica/error-recovery/PanelErrorBoundary'

import { BotTaskMode } from './BotTaskMode'
import { WorkspaceDockPanels } from './WorkspaceDockPanels'
import { WorkspaceMainPage } from './WorkspaceMainPage'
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
  const [taskSessionId, setTaskSessionId] = useState<string | null>(null)
  const surfaceKey = `${ws.scope?.teamId ?? ''}:${ws.selectedSessionId ?? ''}:${ws.mainPageOpen}`
  const [seededSurfaceKey, setSeededSurfaceKey] = useState(surfaceKey)

  if (seededSurfaceKey !== surfaceKey) {
    setSeededSurfaceKey(surfaceKey)
    setTaskSessionId(null)
  }
  const taskOpen = Boolean(taskSessionId) && !ws.mainPageOpen

  return (
    <div className="flex flex-1 min-h-0 min-w-0 overflow-hidden">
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
              onOpenTask={setTaskSessionId}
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
            onClose={() => setTaskSessionId(null)}
          >
            <BotTaskMode
              ws={ws}
              user={user}
              teamId={ws.scope.teamId}
              sessionId={taskSessionId}
              onSessionChange={setTaskSessionId}
              onBack={() => setTaskSessionId(null)}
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
  )
}
