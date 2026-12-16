// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useSyncExternalStore } from 'react'

import { readAccountStorage, writeAccountStorage } from '../app/accountStorage.ts'

import type { WorkspaceSelection } from '../mexerica/project-workspaces/contract.ts'

/*
 * A standalone folder can also belong to a named project in ProjectCatalog. A task's own `workspace` places it in
 * one, so this list only keeps folders added here before they have a task. It
 * lives where the folders do: on this computer, per account and team.
 */
const storageKey = (teamId: string) => `nuphos.taskProjects.${teamId}`
const added = new Map<string, string[]>()
const listeners = new Set<() => void>()
let next: {
  teamId: string
  path: string | null
  label?: string
  projectId?: string
  groupId?: string
  workspace?: WorkspaceSelection
} | null = null

const preparing = new WeakSet<object>()

export function markTaskWorkspacePreparing(intent: object, pending: boolean) {
  if (pending) preparing.add(intent)
  else preparing.delete(intent)
  emit()
}

export function useTaskWorkspacePreparing(teamId: string | undefined) {
  return useSyncExternalStore(subscribe, () => {
    const intent = nextTaskIntent(teamId)

    return Boolean(intent && preparing.has(intent))
  })
}
function emit() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function parseProjects(raw: string | null): string[] {
  try {
    const value: unknown = JSON.parse(raw ?? '[]')

    return Array.isArray(value) ? value.filter((path) => typeof path === 'string') : []
  } catch {
    return []
  }
}

export function addedProjects(teamId: string): string[] {
  let list = added.get(teamId)

  if (!list) {
    list = parseProjects(readAccountStorage(storageKey(teamId)))
    added.set(teamId, list)
  }

  return list
}

function save(teamId: string, list: string[]) {
  added.set(teamId, list)
  writeAccountStorage(storageKey(teamId), JSON.stringify(list))
  emit()
}

export function addProject(teamId: string, path: string) {
  if (!addedProjects(teamId).includes(path)) save(teamId, [...addedProjects(teamId), path])
}

export function removeProject(teamId: string, path: string) {
  save(
    teamId,
    addedProjects(teamId).filter((p) => p !== path),
  )
}

/** The project the next new task starts in: set by a project's "+", cleared by plain New task. */
export function startNextTaskIn(
  teamId: string,
  path: string | null,
  label?: string,
  projectId?: string,
  groupId?: string,
  workspace?: WorkspaceSelection,
) {
  next =
    path || projectId
      ? {
          teamId,
          path,
          label,
          projectId,
          ...(groupId && { groupId }),
          ...(workspace && { workspace }),
        }
      : null
  emit()
}

export function nextTaskIntent(teamId: string | undefined) {
  return next?.teamId === teamId ? next : null
}

export function selectNextTaskWorkspace(teamId: string, workspace: WorkspaceSelection) {
  if (next?.teamId !== teamId || !next.path) return
  next = { ...next, workspace }
  emit()
}

export function useNextTaskIntent(teamId: string | undefined) {
  return useSyncExternalStore(subscribe, () => nextTaskIntent(teamId))
}

/** The person's group (Projects area) the next new task is born in, inside its project. */
export function nextTaskGroupId(teamId: string | undefined): string | undefined {
  return next && next.teamId === teamId && next.projectId ? next.groupId : undefined
}

/** The team project (MEP-500) the next new task opens in, kept whichever computer runs it. */
export function nextTaskProjectId(teamId: string | undefined): string | undefined {
  return next && next.teamId === teamId ? next.projectId : undefined
}

export function nextTaskProject(teamId: string | undefined): string | null {
  return next && next.teamId === teamId ? next.path : null
}

/** A project's folder is on this computer, so picking an agent elsewhere starts a plain task. */
export function pickNextTaskAgent(teamId: string | undefined, onThisComputer: boolean) {
  if (teamId && !onThisComputer && nextTaskProject(teamId))
    startNextTaskIn(teamId, null, next?.label, next?.projectId)
}

/** Takes the folder the task being started works in; only an agent on a computer has folders. */
export function takeNextTaskWorkspace(teamId: string | undefined, runtime: { kind: string }) {
  const path = nextTaskProject(teamId)

  if (path || nextTaskProjectId(teamId)) startNextTaskIn(teamId!, null)

  return path && runtime.kind === 'local' ? { kind: 'folder' as const, path } : undefined
}

export function useAddedProjects(teamId: string): string[] {
  return useSyncExternalStore(subscribe, () => addedProjects(teamId))
}

export function useNextTaskLabel(teamId: string | undefined) {
  return useSyncExternalStore(subscribe, () =>
    next && next.teamId === teamId ? next.label : undefined,
  )
}

export function useNextTaskProject(teamId: string | undefined): string | null {
  return useSyncExternalStore(subscribe, () => nextTaskProject(teamId))
}

/** A folder's own name, as the sidebar lists its project. */
export function projectName(path: string): string {
  return path.split(/[\\/]/).findLast(Boolean) ?? path
}
