// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import path from 'node:path'

import { hashPattern, oidPattern, requireUuid, uuidPattern } from './paths.ts'
import { object } from './store.ts'

import type { WorktreeRecord } from '../../src/mexerica/project-workspaces/contract.ts'

type ProjectGrant = { id: string; path: string; identity: string; revoked?: boolean }
export type StoredWorktree = WorktreeRecord & { identity: string | null }
type Binding = { id: string; sessionId: string }
export type Registry = {
  version: 1
  projects: ProjectGrant[]
  worktrees: StoredWorktree[]
  bindings: Binding[]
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
    (value.revoked === undefined || typeof value.revoked === 'boolean')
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
        value.pullNumber > 0))
  )
}
export function validRegistry(value: unknown): value is Registry {
  return (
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
  )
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
