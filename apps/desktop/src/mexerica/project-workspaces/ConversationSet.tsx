import { useCallback, useState } from 'react'

import { refreshWorktrees, workspaceRequest } from './projectWorkspaceClient.ts'
import { folderName } from './plain-status.ts'
import { SetActions } from './SetActions.tsx'
import { useWorkspacePolling } from './useProjectWorkspaces.ts'
import { WorktreeBadge } from './WorktreeBadge.tsx'

import type { WorkspaceSetStatus, WorktreeAction, WorktreeRecord } from './contract.ts'

/** A conversation bound to a multi-repository copy: one pill per folder and one manage dialog. */
export function ConversationSet({
  setId,
  members,
  teamId,
  visible,
  managing,
  onManage,
  onAskBot,
}: {
  setId: string
  members: WorktreeRecord[]
  teamId: string
  visible: boolean
  managing: boolean
  onManage: (open: boolean) => void
  onAskBot?: (prompt: string) => void
}) {
  const [status, setStatus] = useState<WorkspaceSetStatus>()
  const refresh = useCallback(async () => {
    setStatus(await workspaceRequest('project-workspaces:set-status', teamId, { id: setId }))
  }, [teamId, setId])

  useWorkspacePolling(refresh, 4500, visible)

  const shown = status?.set.members ?? members

  async function action(kind: 'complete' | 'discard') {
    const done = await workspaceRequest('project-workspaces:set-action', teamId, {
      id: setId,
      action: kind,
    })

    await refresh()
    await refreshWorktrees(teamId)

    return done
  }

  async function memberAction(id: string, kind: WorktreeAction) {
    const done = await workspaceRequest('project-workspaces:action', teamId, { id, action: kind })

    await refresh()
    await refreshWorktrees(teamId)

    return done
  }

  return (
    <>
      {shown.map((record) => (
        <WorktreeBadge
          key={record.id}
          record={record}
          label={folderName(record)}
          status={status?.members.find((member) => member.id === record.id)?.status}
          onOpen={() => onManage(true)}
        />
      ))}
      {managing && (
        <SetActions
          members={shown}
          status={status}
          teamId={teamId}
          onClose={() => onManage(false)}
          onAction={action}
          onMemberAction={memberAction}
          onAskBot={onAskBot}
          onRefresh={async () => {
            await refresh()
            await refreshWorktrees(teamId)
          }}
        />
      )}
    </>
  )
}
