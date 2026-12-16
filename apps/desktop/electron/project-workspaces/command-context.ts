// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import path from 'node:path'

import { stillCurrent } from '../account-request.ts'

import { observeAccount } from './command-processes.ts'
import { Commands } from './commands.ts'
import { requireUuid } from './paths.ts'
import { projectScope, worktreesFor } from './service.ts'
import { RecentReads } from './store.ts'

import type { CommandContext } from '../../src/mexerica/project-workspaces/contract.ts'
import type { SignedIn } from '../account-request.ts'
import type { Worktrees } from './worktrees.ts'

async function loadCommandContext(store: Worktrees, scope: string, input: CommandContext) {
  const project = await store.project(input.projectId)
  const worktree = input.workspaceId === undefined ? null : store.get(input.workspaceId)

  if (worktree && (project.projectKey !== worktree.projectKey || !worktree.sessionId))
    throw new Error('Project command workspace is unavailable')
  const workspace = worktree ? await store.effective(worktree.id) : project.path

  const workspaceKey = worktree?.id ?? project.identity
  const commands = new Commands(
    path.join(store.directory, 'commands', `${project.projectKey}.json`),
  )

  return { scope, store, project, worktree, workspace, workspaceKey, commands }
}

const reads = new WeakMap<Worktrees, RecentReads<Awaited<ReturnType<typeof loadCommandContext>>>>()

export function invalidateCommandReads(store: Worktrees) {
  reads.delete(store)
}

export async function commandContext(
  account: SignedIn,
  teamId: string,
  input: CommandContext,
  cached: boolean,
) {
  const scope = projectScope(account, teamId)
  const store = worktreesFor(account, teamId)
  const key =
    requireUuid(input.projectId) +
    (input.workspaceId === undefined ? '' : requireUuid(input.workspaceId))
  const load = () => loadCommandContext(store, scope, input)
  let cache = reads.get(store)

  if (!cache) {
    cache = new RecentReads()
    reads.set(store, cache)
  }
  const context = await (cached ? cache.read(key, load) : load())

  stillCurrent(account)
  observeAccount(account, scope)

  return context
}
