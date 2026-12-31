// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../main/i18n.ts'
import { GithubGitError, localGit } from '../github-git/network.ts'

import type { StoredWorktree } from '../../project-workspaces/registry.ts'

export async function pullTitle(
  record: StoredWorktree,
  head: string,
  message: string | undefined,
  signal?: AbortSignal,
) {
  if (typeof message === 'string' && message.trim()) {
    const first = message.trim().split(/\r?\n/)[0]?.trim() ?? ''

    return first.slice(0, 256)
  }
  const subject = (
    await localGit(record.worktreeRoot, ['log', '-1', '--format=%s', head], { signal })
  ).trim()
  const line = subject.split(/\r?\n/)[0]?.trim()

  if (!line) throw new GithubGitError('unknown', 'No commit summary available')

  return line.slice(0, 256)
}

export async function pullBody(record: StoredWorktree, head: string, signal?: AbortSignal) {
  const log = (
    await localGit(
      record.worktreeRoot,
      ['log', '--format=- %s', '-n', '50', `refs/heads/${record.baseBranch}..${head}`],
      { signal },
    )
  ).trimEnd()
  const lines = log ? log.split(/\r?\n/).slice(0, 50) : []

  return [t('Changes from {branch}.', { branch: record.branch }), '', ...lines].join('\n').trimEnd()
}
