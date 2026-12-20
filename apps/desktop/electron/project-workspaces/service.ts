// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { mkdirSync, realpathSync } from 'node:fs'
import { realpath } from 'node:fs/promises'
import path from 'node:path'

import { app } from 'electron'

import { stillCurrent } from '../account-request.ts'
import { callJson } from '../agent/http.ts'
import { localTerminals } from '../local-terminal.ts'
import { readDeviceIdentity } from '../main/device-identity.ts'
import { waitForClones } from '../mexerica/project-clone/clone.ts'
import { digest } from '../project-memory/sources-git.ts'

import { processes } from './command-processes.ts'
import { isInside, requireUuid } from './paths.ts'
import { object } from './store.ts'
import { validateWorkspaceTurns, workspaceTurnActive } from './turns.ts'
import { Worktrees } from './worktrees.ts'

import type { AgentConversationDetail } from '../../src/api/agent-types.ts'
import type { WorktreeRecord } from '../../src/mexerica/project-workspaces/contract.ts'
import type { RuntimeInstance } from '../../src/types/runtime.ts'
import type { SignedIn } from '../account-request.ts'
import type { RunConfig } from './process-manager.ts'
import type { WorkspaceTurn } from './turns.ts'

export function projectScope(account: SignedIn, teamId: string) {
  if (!account.userId || typeof teamId !== 'string' || !/^[\w-]{1,128}$/.test(teamId))
    throw new Error('Invalid project account')

  return digest(JSON.stringify([account.api, account.userId, teamId]))
}

const stores = new Map<string, Worktrees>()

export const maintenance = new Set<string>()

export function assertWorkspaceAvailable(workspace: string) {
  if ([...maintenance].some((root) => isInside(root, workspace)))
    throw new Error('Worktree maintenance in progress')
}

export function worktreesFor(account: SignedIn, teamId: string) {
  const scope = projectScope(account, teamId)
  let store = stores.get(scope)

  if (!store) {
    const userData = app.getPath('userData')

    mkdirSync(userData, { recursive: true, mode: 0o700 })
    store = new Worktrees(path.join(realpathSync(userData), 'project-workspaces', scope))
    stores.set(scope, store)
  }

  return store
}

export async function verifyTeam(account: SignedIn, teamId: string) {
  const { runtimes } = await callJson<{ runtimes: RuntimeInstance[] }>(
    'GET',
    `/teams/${encodeURIComponent(teamId)}/agent-runtimes?mexericaEngine=1`,
    undefined,
    5000,
    account,
  )

  stillCurrent(account)

  return runtimes
}

export async function verifyRuntime(account: SignedIn, teamId: string, runtimeId: string) {
  const runtimes = await verifyTeam(account, teamId)
  const runtime = runtimes.find((entry) => entry.id === runtimeId && entry.status === 'active')
  const { deviceId } = readDeviceIdentity()
  const prefix = `local_${account.userId}_${deviceId}`
  const local = runtime?.local
    ? runtime.local.deviceId === deviceId && runtime.local.ownerUserId === account.userId
    : runtime?.id === prefix || runtime?.id.startsWith(`${prefix}_`)

  if (!runtime || !local) throw new Error('Worktrees require a runtime on this computer')
}

export async function conversation(account: SignedIn, teamId: string, sessionId: string) {
  return callJson<AgentConversationDetail>(
    'GET',
    `/agent/conversations/${encodeURIComponent(sessionId)}?teamId=${encodeURIComponent(teamId)}&messages=omit`,
    undefined,
    5000,
    account,
  )
}

export async function requireNewConversation(account: SignedIn, teamId: string, sessionId: string) {
  requireUuid(sessionId)
  const existing = await conversation(account, teamId, sessionId).catch((error: unknown) => {
    if (object(error) && error.status === 404) return null
    throw error
  })

  if (existing) throw new Error('This conversation already exists')
}

export function registerWorkspaceTurnGuard() {
  validateWorkspaceTurns(async (turn) => {
    await waitForClones(turn.path)
    await validateConversationWorktree(turn)
  })
}

export async function validateConversationWorktree({
  account,
  teamId,
  sessionId,
  runtimeId,
  path: requested,
}: WorkspaceTurn) {
  if (!teamId || !account.userId) return
  const store = worktreesFor(account, teamId)
  const record = store.binding(sessionId)

  if (!record) {
    // A managed directory cannot be supplied under a different or unreserved conversation ID.
    const managed = path.dirname(store.directory)

    if (requested) {
      const resolved = path.resolve(requested)
      const canonical = await realpath(resolved).catch(() => resolved)

      if (isInside(managed, resolved) || isInside(managed, canonical))
        throw new Error('Unbound worktree')
    }

    return
  }
  if (
    record.sessionId !== sessionId ||
    record.state !== 'ready' ||
    (runtimeId && runtimeId !== record.runtimeId) ||
    (requested && requested !== record.workspacePath) ||
    maintenance.has(record.worktreeRoot)
  )
    throw new Error('Conversation worktree is unavailable')
  await store.effective(record.id)
  stillCurrent(account)
  if (maintenance.has(record.worktreeRoot)) throw new Error('Worktree maintenance in progress')
}

export async function maintainWorktree<T>(
  account: SignedIn,
  teamId: string,
  record: WorktreeRecord,
  destination: string | undefined,
  confirm: (commands: number, terminals: number) => Promise<boolean>,
  operation: () => Promise<T>,
) {
  const roots = [record.worktreeRoot, ...(destination ? [destination] : [])]

  if (roots.some((root) => maintenance.has(root)))
    throw new Error('Worktree maintenance in progress')
  for (const root of roots) maintenance.add(root)
  try {
    if (record.sessionId) {
      if (workspaceTurnActive(account, teamId, record.sessionId))
        throw new Error('Wait for the conversation turn to finish')
      const detail = await conversation(account, teamId, record.sessionId).catch(
        (error: unknown) => {
          if (object(error) && error.status === 404) return null
          throw error
        },
      )

      if (detail) {
        const queued = await callJson<{ messages: unknown[] }>(
          'GET',
          `/agent/conversations/${record.sessionId}/queue?teamId=${encodeURIComponent(teamId)}`,
          undefined,
          5000,
          account,
        )

        if (
          detail.isOwner !== true ||
          detail.activeRun ||
          detail.runtimeState?.state === 'active' ||
          queued.messages.length
        )
          throw new Error('Conversation has an active turn or queued messages')
      }
    }
    const matches = (run: RunConfig) => roots.some((root) => isInside(root, run.workspace))
    const running = processes.active(matches)
    const terminals = localTerminals.inDirectories(roots)

    if ((running.length || terminals.length) && !(await confirm(running.length, terminals.length)))
      throw new Error('Worktree maintenance cancelled')
    stillCurrent(account)
    // An interactive PTY can spawn jobs the app cannot track. Wait for its exit
    // notification before revalidating the checkout.
    await Promise.all([processes.stopMatching(matches), localTerminals.closeDirectories(roots)])
    stillCurrent(account)

    return await operation()
  } finally {
    for (const root of roots) maintenance.delete(root)
  }
}
