import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { mutateGit, verifyGitConfig } from './git.ts'
import { oidPattern } from './paths.ts'

const AUTHOR = {
  GIT_AUTHOR_NAME: 'Mexerica',
  GIT_AUTHOR_EMAIL: 'copy@mexerica.invalid',
  GIT_COMMITTER_NAME: 'Mexerica',
  GIT_COMMITTER_EMAIL: 'copy@mexerica.invalid',
}

/**
 * The project as it is on disk, as a commit no branch of the person's points to: what they changed
 * and have not committed goes along, new files included, and ignored files stay out. It is built in
 * an index of its own, so their files, staged changes and branches are untouched.
 */
export async function snapshotCommit(
  root: string,
  head: string,
  guard: () => void,
): Promise<string> {
  await verifyGitConfig(root)
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'mexerica-copy-'))
  const env = { GIT_INDEX_FILE: path.join(temporary, 'index') }
  const git = async (...args: string[]) => (await mutateGit(root, args, guard, env)).trim()

  try {
    await git('read-tree', head)
    await git('add', '--all', '--', ':/')
    const tree = await git('write-tree')

    if (tree === (await git('rev-parse', `${head}^{tree}`))) return head
    const commit = (
      await mutateGit(root, ['commit-tree', tree, '-p', head, '-m', 'Copy for a plan'], guard, {
        ...env,
        ...AUTHOR,
      })
    ).trim()

    if (!oidPattern.test(commit)) throw new Error('The project could not be copied')

    return commit
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
}
