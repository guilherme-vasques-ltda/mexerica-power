// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n/index.ts'

import type { WorktreeRecord, WorktreeStatus } from './contract.ts'

export function folderName(record: Pick<WorktreeRecord, 'sourceRoot'>): string {
  return record.sourceRoot.split(/[\\/]/).findLast(Boolean) ?? record.sourceRoot
}

export function changedFileCount(status: WorktreeStatus): number {
  return status.staged + status.modified + status.untracked + status.conflicts.length
}

export function fileCountLabel(count: number): string {
  return count === 1 ? t('1 file changed') : t('{count} files changed', { count })
}

function aheadLabel(count: number): string {
  return count === 1
    ? t('1 change ready to add to the main project')
    : t('{count} changes ready to add to the main project', { count })
}

function behindLabel(count: number): string {
  return count === 1
    ? t('1 update waiting from the main project')
    : t('{count} updates waiting from the main project', { count })
}

export function statusSummary(status: WorktreeStatus): string[] {
  const lines: string[] = []
  const changed = changedFileCount(status)

  if (changed > 0) lines.push(fileCountLabel(changed))
  if (status.ahead != null && status.ahead > 0) lines.push(aheadLabel(status.ahead))
  if (status.behind != null && status.behind > 0) lines.push(behindLabel(status.behind))

  return lines.length ? lines : [t('Everything is up to date')]
}

export function disabledReason(
  record: WorktreeRecord,
  status?: WorktreeStatus,
): string | undefined {
  if (!status) return undefined
  if (record.state !== 'closed' && status.missing)
    return t('The isolated copy folder is missing. You can discard it.')
  if (status.operation === 'other' || status.locked)
    return t('Another Git action is running in this copy. Finish it in the terminal.')
  if (status.branch !== record.branch)
    return t('This copy is on another branch. Switch back to {branch} to continue.', {
      branch: record.branch,
    })
  if (status.dirty)
    return t('Save or discard the pending changes before adding to the main project.')
  if (status.behind != null && status.behind > 0) return t('Update from the main project first.')
  if (status.ahead != null && status.ahead > 0)
    return t('Add the changes to the main project before finishing.')

  return undefined
}

export function plainActionError(error: unknown): string {
  let message = ''

  if (error instanceof Error) message = error.message
  else if (typeof error === 'string') message = error

  const plain: [string[], string][] = [
    [['Worktree has local changes'], t('Save or discard the pending changes, then try again.')],
    [
      ['Worktree still has unmerged commits'],
      t('This copy still has changes that are not in the main project. Add them first.'),
    ],
    [
      ['Base branch changed during confirmation'],
      t('The main project changed while you confirmed. Check it and try again.'),
    ],
    [
      ['Worktree changed during confirmation'],
      t('The isolated copy changed while you confirmed. Check it and try again.'),
    ],
    [
      ['Base checkout changed or has local changes'],
      t('The main project has pending changes or moved. Check it and try again.'),
    ],
    [
      ['Base checkout is unavailable'],
      t("The main project's folder is not available. Open it and try again."),
    ],
    [['has local changes'], t('Save or discard the pending changes, then try again.')],
    [
      ['has unmerged commits'],
      t('This copy still has changes that are not in the main project. Add them first.'),
    ],
    [['is missing its checkout'], t('The isolated copy folder is missing. You can discard it.')],
    [
      ['Worktree is missing or locked'],
      t('The isolated copy is missing or busy. Check the folder and try again.'),
    ],
    [
      [
        'Unexpected branch or Git operation in progress',
        'Finish the Git operation first',
        'has a Git operation in progress',
        'is locked',
      ],
      t('Another Git action is running in this copy. Finish it in the terminal.'),
    ],
  ]
  const match = plain.find(([needles]) => needles.some((needle) => message.includes(needle)))

  return match?.[1] ?? t('Could not finish this in the isolated copy. Try again.')
}

export function conflictPrompt(record: WorktreeRecord, status: WorktreeStatus): string {
  const files = status.conflicts.map((file) => `- ${file}`).join('\n')

  return t(
    'Resolve the conflicts in these files in the isolated copy at {folder}:\n{files}\n\nCopy branch: {branch}\nMain project branch: {baseBranch}\n\nOnly fix the conflicts in these files. After fixing each file, run `git add` on it. Do not run `git rebase --continue` or `git rebase --abort`, do not merge, push or delete anything. The person will click to continue the update.',
    {
      folder: record.worktreeRoot,
      files,
      branch: record.branch,
      baseBranch: record.baseBranch,
    },
  )
}
