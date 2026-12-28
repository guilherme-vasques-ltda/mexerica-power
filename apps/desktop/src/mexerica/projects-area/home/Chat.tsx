import { useMemo } from 'react'

import { WorkspacePaneContext, useWorkspacePane } from '../../../app/workspace/WorkspacePaneContext'
import { AgentPanel } from '../../../components/agent/AgentPanel'
import { useCurrentUser } from '../../../hooks/useCurrentUser'

/** What the chats of a project need from the workspace. */
export type ProjectChatHost = {
  isTeamAdmin?: boolean
  onOpenNuphosLink?: (href: string, beside?: boolean) => boolean
  onOpenSettingsSection?: (section: string) => void
}

/** A chat of the project, apart from the conversation under this page: its own pane, its own state. */
export function Chat({
  teamId,
  sessionId,
  host,
  onOpenConversation,
  onLeft,
}: {
  teamId: string
  sessionId: string
  host: ProjectChatHost
  onOpenConversation: (sessionId: string) => void
  /** The chat could not be opened, or is gone. */
  onLeft: () => void
}) {
  const pane = useWorkspacePane()
  const user = useCurrentUser()
  const scoped = useMemo(
    () => (pane ? { ...pane, paneId: `${pane.paneId}:project:${sessionId}` } : null),
    [pane, sessionId],
  )

  return (
    <WorkspacePaneContext value={scoped}>
      <AgentPanel
        variant="page"
        open
        userName={user?.name}
        teamId={teamId}
        sessionId={sessionId}
        isTeamAdmin={host.isTeamAdmin}
        autoFocusComposer
        onSessionChange={(next) => {
          if (!next) onLeft()
          else if (next !== sessionId) onOpenConversation(next)
        }}
        onOpenNuphosLink={host.onOpenNuphosLink}
        onOpenAgentSettings={() => host.onOpenSettingsSection?.('workspace.computers')}
      />
    </WorkspacePaneContext>
  )
}
