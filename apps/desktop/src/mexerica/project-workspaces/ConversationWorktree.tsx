// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useState } from 'react'

import { useWorkspacePolling } from './useProjectWorkspaces.ts'
import { refreshWorktrees, workspaceRequest } from './projectWorkspaceClient.ts'
import { WorktreeActions } from './WorktreeActions.tsx'
import { WorktreeBadge } from './WorktreeBadge.tsx'

import type { WorktreeAction, WorktreeRecord, WorktreeStatus } from './contract.ts'

export function ConversationWorktree({
  record,
  teamId,
  visible,
  managing,
  onManage,
  onNew,
  onTerminal,
  onChanges,
}: {
  record: WorktreeRecord
  teamId: string
  visible: boolean
  managing: boolean
  onManage: (open: boolean) => void
  onNew: () => void
  onTerminal: () => Promise<unknown>
  onChanges: () => Promise<unknown>
}) {
  const [status, setStatus] = useState<WorktreeStatus>()
  const id = record.id
  const refresh = useCallback(async () => {
    setStatus(await workspaceRequest('project-workspaces:status', teamId, { id }))
  }, [teamId, id])

  useWorkspacePolling(refresh, 4500, visible)

  async function action(kind: WorktreeAction) {
    const done = await workspaceRequest('project-workspaces:action', teamId, { id, action: kind })

    await refresh()
    await refreshWorktrees(teamId)

    return done
  }

  return (
    <>
      <WorktreeBadge record={record} status={status} onOpen={() => onManage(true)} />
      {managing && (
        <WorktreeActions
          record={record}
          status={status}
          onRefresh={async () => {
            setStatus(
              await workspaceRequest('project-workspaces:status', teamId, { id, recover: true }),
            )
            await refreshWorktrees(teamId)
          }}
          onAction={action}
          onClose={() => onManage(false)}
          onNew={onNew}
          onTerminal={onTerminal}
          onChanges={onChanges}
        />
      )}
    </>
  )
}
