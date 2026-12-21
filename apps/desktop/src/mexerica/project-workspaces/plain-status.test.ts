import assert from 'node:assert/strict'
import test from 'node:test'

import {
  changedFileCount,
  conflictPrompt,
  disabledReason,
  fileCountLabel,
  folderName,
  plainActionError,
  statusSummary,
} from './plain-status.ts'

import type { WorktreeRecord, WorktreeStatus } from './contract.ts'

const record: WorktreeRecord = {
  id: '765985bd-f2fa-4a47-be79-21bedad5de01',
  sessionId: 'session',
  runtimeId: 'runtime',
  projectId: 'project',
  projectKey: 'key',
  repositoryId: 'repo',
  sourceRoot: '/source',
  relativeProjectPath: 'apps/site',
  worktreeRoot: '/worktrees/task',
  workspacePath: '/worktrees/task/apps/site',
  branch: 'mep/task-a13f82c4',
  baseBranch: 'main',
  baseCommit: 'abc',
  createdAt: 0,
  state: 'ready',
}

const status: WorktreeStatus = {
  id: record.id,
  branch: record.branch,
  head: 'def',
  dirty: true,
  staged: 1,
  modified: 1,
  untracked: 2,
  ignored: 1,
  ahead: 3,
  behind: 1,
  conflicts: [],
  operation: null,
  locked: false,
  missing: false,
}

test('summary lines describe changed files, changes to add and updates to bring in', () => {
  assert.deepEqual(statusSummary(status), [
    '4 files changed',
    '3 changes ready to add to the main project',
    '1 update waiting from the main project',
  ])
  assert.deepEqual(
    statusSummary({
      ...status,
      staged: 1,
      modified: 0,
      untracked: 0,
      ignored: 99,
      ahead: 1,
      behind: 2,
    }),
    [
      '1 file changed',
      '1 change ready to add to the main project',
      '2 updates waiting from the main project',
    ],
  )
  assert.equal(changedFileCount({ ...status, conflicts: ['a', 'b'] }), 6)
  assert.equal(fileCountLabel(1), '1 file changed')
  assert.equal(fileCountLabel(0), '0 files changed')
})

test('a clean copy says everything is up to date and hides ignored files', () => {
  const clean = {
    ...status,
    staged: 0,
    modified: 0,
    untracked: 0,
    ignored: 12,
    ahead: 0,
    behind: 0,
  }

  assert.deepEqual(statusSummary(clean), ['Everything is up to date'])
})

test('disabled reasons pick the first action that blocks the copy', () => {
  const clean = {
    ...status,
    dirty: false,
    staged: 0,
    modified: 0,
    untracked: 0,
    ignored: 0,
    ahead: 0,
    behind: 0,
  }

  assert.equal(
    disabledReason(record, { ...clean, dirty: true, behind: 2, ahead: 2 }),
    'Save or discard the pending changes before adding to the main project.',
  )
  assert.equal(
    disabledReason(record, { ...clean, behind: 2, ahead: 2 }),
    'Update from the main project first.',
  )
  assert.equal(
    disabledReason(record, { ...clean, ahead: 2 }),
    'Add the changes to the main project before finishing.',
  )
  assert.equal(
    disabledReason(record, { ...clean, operation: 'other' }),
    'Another Git action is running in this copy. Finish it in the terminal.',
  )
  assert.equal(
    disabledReason(record, { ...clean, locked: true }),
    'Another Git action is running in this copy. Finish it in the terminal.',
  )
  assert.equal(
    disabledReason(record, { ...clean, branch: 'other' }),
    'This copy is on another branch. Switch back to mep/task-a13f82c4 to continue.',
  )
  assert.equal(
    disabledReason(record, { ...clean, missing: true }),
    'The isolated copy folder is missing. You can discard it.',
  )
  assert.equal(disabledReason(record, clean), undefined)
  assert.equal(disabledReason(record, undefined), undefined)
})

test('engine errors become plain sentences and never show the raw message', () => {
  const cases: [string, string][] = [
    ['Worktree has local changes', 'Save or discard the pending changes, then try again.'],
    [
      'Worktree still has unmerged commits',
      'This copy still has changes that are not in the main project. Add them first.',
    ],
    [
      'Base branch changed during confirmation',
      'The main project changed while you confirmed. Check it and try again.',
    ],
    [
      'Worktree changed during confirmation',
      'The isolated copy changed while you confirmed. Check it and try again.',
    ],
    [
      'Base checkout changed or has local changes',
      'The main project has pending changes or moved. Check it and try again.',
    ],
    [
      'Base checkout is unavailable',
      "The main project's folder is not available. Open it and try again.",
    ],
    [
      'Worktree is missing or locked',
      'The isolated copy is missing or busy. Check the folder and try again.',
    ],
    [
      'Unexpected branch or Git operation in progress',
      'Another Git action is running in this copy. Finish it in the terminal.',
    ],
    [
      'Finish the Git operation first',
      'Another Git action is running in this copy. Finish it in the terminal.',
    ],
  ]

  for (const [engine, plain] of cases) {
    const shown = plainActionError(new Error(`Error invoking remote method: ${engine}`))

    assert.equal(shown, plain)
    assert.ok(!shown.includes(engine))
  }
  assert.equal(
    plainActionError(new Error('something else')),
    'Could not finish this in the isolated copy. Try again.',
  )
  assert.equal(
    plainActionError('Worktree has local changes'),
    'Save or discard the pending changes, then try again.',
  )
  assert.equal(plainActionError(null), 'Could not finish this in the isolated copy. Try again.')
})

test('the conflict prompt names the copy, branches, files and the limits for the Bot', () => {
  const prompt = conflictPrompt(record, {
    ...status,
    operation: 'rebase',
    conflicts: ['apps/site/readme.txt', 'apps/site/page.tsx'],
  })

  assert.match(prompt, /\/worktrees\/task/)
  assert.match(prompt, /mep\/task-a13f82c4/)
  assert.match(prompt, /main/)
  assert.match(prompt, /apps\/site\/readme\.txt/)
  assert.match(prompt, /apps\/site\/page\.tsx/)
  assert.match(prompt, /git add/)
  assert.match(prompt, /git rebase --continue/)
  assert.match(prompt, /git rebase --abort/)
  assert.match(prompt, /do not merge, push or delete/)
})

test('names a folder by its last path part on every system', () => {
  assert.equal(folderName({ sourceRoot: '/projects/api' }), 'api')
  assert.equal(folderName({ sourceRoot: 'C:\\projects\\site\\' }), 'site')
})

test('turns multi-repository copy errors into plain sentences', () => {
  const member = (reason: string) => new Error(`Workspace set member p1 ${reason}`)

  assert.equal(
    plainActionError(member('has local changes')),
    'Save or discard the pending changes, then try again.',
  )
  assert.equal(
    plainActionError(member('has unmerged commits')),
    'This copy still has changes that are not in the main project. Add them first.',
  )
  assert.equal(
    plainActionError(member('is missing its checkout')),
    'The isolated copy folder is missing. You can discard it.',
  )
  assert.equal(
    plainActionError(member('has a Git operation in progress')),
    'Another Git action is running in this copy. Finish it in the terminal.',
  )
  assert.equal(
    plainActionError(member('is locked')),
    'Another Git action is running in this copy. Finish it in the terminal.',
  )
})
