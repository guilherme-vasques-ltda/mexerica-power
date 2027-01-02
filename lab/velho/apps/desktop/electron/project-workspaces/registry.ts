// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import path from 'node:path'

import { hashPattern, oidPattern, requireUuid, uuidPattern } from './paths.ts'
import { object } from './store.ts'

import type {
  WorkspaceSetRecord,
  WorktreeRecord,
  WorktreeStatus,
} from '../../src/mexerica/project-workspaces/contract.ts'

export type { WorkspaceSetRecord, WorktreeRecord, WorktreeStatus }

type ProjectGrant = {
  id: string
  path: string
  identity: string
  revoked?: boolean
  parentId?: string
}
export type StoredWorktree = WorktreeRecord & { identity: string | null }
type Binding = { id: string; sessionId: string }
export type StoredSet = {
  id: string
  slug: string
  branch: string
  root?: string
  sessionId: string | null
  runtimeId: string
  members: string[]
  createdAt: number
  closedAt?: number
}
export type Registry = {
  version: 1
  projects: ProjectGrant[]
  worktrees: StoredWorktree[]
  bindings: Binding[]
  sets?: StoredSet[]
}

function validGrant(value: unknown): value is ProjectGrant {
  return (
    object(value) &&
    typeof value.id === 'string' &&
    uuidPattern.test(value.id) &&
    typeof value.path === 'string' &&
    path.isAbsolute(value.path) &&
    typeof value.identity === 'string' &&
    hashPattern.test(value.identity) &&
    (value.revoked === undefined || typeof value.revoked === 'boolean') &&
    (value.parentId === undefined ||
      (typeof value.parentId === 'string' && uuidPattern.test(value.parentId)))
  )
}
function validWorktree(value: unknown): value is StoredWorktree {
  return (
    object(value) &&
    ['id', 'projectId'].every((key) => uuidPattern.test(String(value[key]))) &&
    (value.sessionId === null ||
      (typeof value.sessionId === 'string' && uuidPattern.test(value.sessionId))) &&
    [
      'runtimeId',
      'sourceRoot',
      'relativeProjectPath',
      'worktreeRoot',
      'workspacePath',
      'branch',
      'baseBranch',
    ].every((key) => typeof value[key] === 'string') &&
    ['repositoryId', 'projectKey'].every((key) => hashPattern.test(String(value[key]))) &&
    oidPattern.test(String(value.baseCommit)) &&
    (value.identity === null ||
      (typeof value.identity === 'string' && hashPattern.test(value.identity))) &&
    typeof value.createdAt === 'number' &&
    ['creating', 'ready', 'closed', 'missing'].includes(String(value.state)) &&
    (value.pullUrl === undefined ||
      (typeof value.pullUrl === 'string' && value.pullUrl.startsWith('https://github.com/'))) &&
    (value.pullNumber === undefined ||
      (typeof value.pullNumber === 'number' &&
        Number.isSafeInteger(value.pullNumber) &&
        value.pullNumber > 0)) &&
    (value.forPlan === undefined || typeof value.forPlan === 'boolean') &&
    (value.setId === undefined ||
      (typeof value.setId === 'string' && uuidPattern.test(value.setId)))
  )
}
function validSet(value: unknown): value is StoredSet {
  return (
    object(value) &&
    typeof value.id === 'string' &&
    uuidPattern.test(value.id) &&
    typeof value.slug === 'string' &&
    typeof value.branch === 'string' &&
    (value.root === undefined || (typeof value.root === 'string' && path.isAbsolute(value.root))) &&
    (value.sessionId === null ||
      (typeof value.sessionId === 'string' && uuidPattern.test(value.sessionId))) &&
    typeof value.runtimeId === 'string' &&
    Array.isArray(value.members) &&
    value.members.length >= 2 &&
    value.members.length <= 20 &&
    value.members.every((member) => typeof member === 'string' && uuidPattern.test(member)) &&
    new Set(value.members).size === value.members.length &&
    typeof value.createdAt === 'number' &&
    (value.closedAt === undefined || typeof value.closedAt === 'number')
  )
}
export function validRegistry(value: unknown): value is Registry {
  if (!(
    object(value) &&
    value.version === 1 &&
    Array.isArray(value.projects) &&
    value.projects.every(validGrant) &&
    Array.isArray(value.worktrees) &&
    value.worktrees.every(validWorktree) &&
    Array.isArray(value.bindings) &&
    value.bindings.every(
      (item: unknown) =>
        object(item) &&
        typeof item.id === 'string' &&
        uuidPattern.test(item.id) &&
        typeof item.sessionId === 'string' &&
        uuidPattern.test(item.sessionId),
    )
  ))
    return false

  return value.sets === undefined || (Array.isArray(value.sets) && value.sets.every(validSet))
}

export function workspaceSets(registry: Registry): WorkspaceSetRecord[] {
  return (registry.sets ?? []).map((set) => ({
    ...set,
    // Sets saved before they had one folder keep an empty root and cannot run turns.
    root: set.root ?? '',
    members: set.members.flatMap((id) => registry.worktrees.filter((record) => record.id === id)),
  }))
}

export function workspaceRecords(registry: Registry) {
  const { worktrees, bindings } = registry
  const sessions = new Map<string, string[]>()

  for (const binding of bindings) {
    const known = sessions.get(binding.id) ?? []

    known.push(binding.sessionId)
    sessions.set(binding.id, known)
  }

  return worktrees.map((record) => ({ ...record, sessionHistory: sessions.get(record.id) ?? [] }))
}

export function requireWorktree(records: StoredWorktree[], rawId: string) {
  const id = requireUuid(rawId)
  const record = records.find((item) => item.id === id)

  if (!record) throw new Error('Unknown worktree')

  return record
}

export function conversationBinding(registry: Registry, sessionId: string) {
  const match = registry.bindings.find((binding) => binding.sessionId === sessionId)

  return match && requireWorktree(registry.worktrees, match.id)
}

/** Lets a conversation work outside the copy it started in. */
export function releaseConversation(registry: Registry, sessionId: string) {
  registry.bindings = registry.bindings.filter((entry) => entry.sessionId !== sessionId)
}

export function forgetFailedCheckout(
  registry: Registry,
  id: string,
  cleaned: boolean,
  identity?: string,
) {
  registry.bindings = registry.bindings.filter((entry) => entry.id !== id)
  if (cleaned) registry.worktrees = registry.worktrees.filter((entry) => entry.id !== id)
  else
    Object.assign(requireWorktree(registry.worktrees, id), {
      state: 'missing',
      sessionId: null,
      identity: identity ?? null,
    })
}
