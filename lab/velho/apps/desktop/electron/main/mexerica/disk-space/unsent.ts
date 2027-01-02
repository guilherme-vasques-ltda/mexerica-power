// Asks Git whether a project folder holds work that exists only on this Mac. Git runs without hooks,
// filters, network or index refresh, so it only reads; a repository that sets its own programs is
// refused, and its folder counts as one Git could not tell about.
import {
  gitStatusRecords,
  inspectGitLarge,
  verifyGitConfig,
} from '../../../project-workspaces/git.ts'

export type Repository = {
  root: string
  /** A linked worktree: its other branches and stashes stay in the main repository. */
  linked: boolean
}

export async function hasUnsentWork({ root, linked }: Repository): Promise<boolean> {
  await verifyGitConfig(root)
  for await (const record of gitStatusRecords(root))
    if (!record.startsWith('# ') && !record.startsWith('! ')) return true
  const commits = await inspectGitLarge(
    root,
    'rev-list',
    '--max-count=1',
    linked ? 'HEAD' : '--all',
    '--not',
    '--remotes',
  )

  return commits.trim() !== ''
}
