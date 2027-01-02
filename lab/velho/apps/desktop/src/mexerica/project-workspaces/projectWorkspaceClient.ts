// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { accountScoped } from '../../app/accountStorage.ts'

import type { WorkspaceChannel, WorkspaceRequests, WorktreeRecord } from './contract.ts'

const records = new Map<string, WorktreeRecord[]>()
const requests = new Map<string, Promise<WorktreeRecord[]>>()
const listeners = new Set<() => void>()

export function workspaceRequest<K extends WorkspaceChannel>(
  channel: K,
  teamId: string,
  input: WorkspaceRequests[K]['input'],
): Promise<WorkspaceRequests[K]['result']> {
  if (!window.api?.projectWorkspace)
    return Promise.reject(new Error('Project workspaces unavailable'))

  return window.api.projectWorkspace(channel, teamId, input)
}

const keyFor = (teamId: string) => accountScoped(`project-workspaces:${teamId}`)

export function refreshWorktrees(teamId: string) {
  const key = keyFor(teamId)
  const pending = requests.get(key)

  if (pending) return pending
  const request = workspaceRequest('project-workspaces:list', teamId, null)
    .then((next) => {
      if (JSON.stringify(records.get(key)) !== JSON.stringify(next)) {
        records.set(key, next)
        for (const listener of listeners) listener()
      }

      return next
    })
    .finally(() => requests.delete(key))

  requests.set(key, request)

  return request
}

export function subscribeToWorktrees(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function knownConversationWorktree(teamId: string, sessionId: string) {
  return records
    .get(keyFor(teamId))
    ?.find((record) => record.sessionId === sessionId || record.sessionHistory?.includes(sessionId))
}

export function getWorktrees(teamId: string | undefined) {
  return teamId ? records.get(keyFor(teamId)) : undefined
}
