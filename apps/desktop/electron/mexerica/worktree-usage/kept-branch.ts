// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { commitOf, inspectGit } from '../../project-workspaces/git.ts'

import type { WorktreeStatus } from '../../../src/mexerica/project-workspaces/contract.ts'
import type { Worktrees } from '../../project-workspaces/worktrees.ts'

/** Marks a closed copy whose finished branch still exists, so the list can offer to delete it. */
export async function withKeptBranch(store: Worktrees, status: WorktreeStatus) {
  const record = store.get(status.id)

  if (record.state !== 'closed' || !record.branch.startsWith('mep/')) return status
  try {
    const project = await store.project(record.projectId)
    const root = project.git?.root

    if (!root || project.git?.repositoryId !== record.repositoryId) return status
    const head = await commitOf(root, `refs/heads/${record.branch}`)
    const base = await commitOf(root, `refs/heads/${record.baseBranch}`)

    if (!head || !base) return status
    const ahead = await inspectGit(root, 'rev-list', '--count', `${base}..${head}`)

    return ahead.trim() === '0' ? { ...status, branchKept: true } : status
  } catch {
    return status
  }
}
