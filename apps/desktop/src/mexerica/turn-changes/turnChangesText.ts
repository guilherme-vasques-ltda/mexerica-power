// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n/index.ts'

import type { GithubPRFile } from '../../types'
import type { ChangedFileView, TaskChanges } from '../project-workspaces/contract.ts'

type ReadyChanges = Extract<TaskChanges, { state: 'ready' }>

export function toGithubFile(file: ChangedFileView): GithubPRFile {
  const status = file.status === 'deleted' ? 'removed' : file.status

  return {
    filename: file.path,
    status,
    additions: file.additions,
    deletions: file.deletions,
    changes: file.additions + file.deletions,
    patch: file.patch ?? null,
    previousFilename: file.previousPath ?? null,
  }
}

export function unavailableMessage(reason: 'missing' | 'no-base' | 'busy') {
  if (reason === 'busy') return t('Finish the ongoing merge or rebase to see the changes.')
  if (reason === 'no-base') return t('This task has no base branch to compare with.')

  return t('The worktree is no longer available.')
}

export function summaryText(data: ReadyChanges) {
  const count = data.files.length
  const added = data.files.reduce((sum, file) => sum + file.additions, 0)
  const deleted = data.files.reduce((sum, file) => sum + file.deletions, 0)
  const template =
    count === 1 ? '{count} file · +{added} −{deleted}' : '{count} files · +{added} −{deleted}'

  return t(template, { count, added, deleted })
}

export function diffCommentSummary(count: number) {
  const template =
    count === 1 ? '{count} comment in the message' : '{count} comments in the message'

  return t(template, { count })
}

export function omittedMessage(omitted: NonNullable<ChangedFileView['omitted']>) {
  if (omitted === 'binary') return t('Binary file, not shown.')
  if (omitted === 'tooLarge') return t('File too large to show.')
  if (omitted === 'generated') return t('Generated file, hidden.')

  return t('Link or special file, not shown.')
}
