// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { test } from 'node:test'

import { worktreeAction } from '../../project-workspaces/worktree-actions.ts'
import { fixture, git, guard } from '../../project-workspaces/worktree-set-fixture.ts'

import { withKeptBranch } from './kept-branch.ts'

const proceed = <T>(_: unknown, _target: string | undefined, run: () => Promise<T>) => run()
const yes = () => Promise.resolve(true)

test('a closed copy keeps offering its finished branch until the branch is deleted', async (t) => {
  const { store, projects, roots } = await fixture(t)
  const record = await store.create(
    {
      projectId: projects[0].id,
      sessionId: randomUUID(),
      runtimeId: 'local-runtime',
      branchSlug: 'task',
    },
    guard,
  )

  assert.equal((await withKeptBranch(store, await store.status(record.id))).branchKept, undefined)
  await worktreeAction(store, record.id, 'discard', yes, guard, proceed)
  assert.equal(store.get(record.id).state, 'closed')
  assert.equal((await withKeptBranch(store, await store.status(record.id))).branchKept, true)
  await worktreeAction(store, record.id, 'delete-branch', yes, guard, proceed)
  assert.equal((await withKeptBranch(store, await store.status(record.id))).branchKept, undefined)
  assert.equal(git(roots[0], 'branch', '--list', record.branch), '')
})

test('a closed copy whose branch holds unmerged commits is not offered for deletion', async (t) => {
  const { store, projects, roots } = await fixture(t)
  const record = await store.create(
    {
      projectId: projects[0].id,
      sessionId: randomUUID(),
      runtimeId: 'local-runtime',
      branchSlug: 'task',
    },
    guard,
  )

  await writeFile(path.join(record.worktreeRoot, 'work.txt'), 'work')
  git(record.worktreeRoot, 'add', 'work.txt')
  git(record.worktreeRoot, 'commit', '-m', 'work')
  await worktreeAction(store, record.id, 'discard', yes, guard, proceed)
  assert.equal((await withKeptBranch(store, await store.status(record.id))).branchKept, undefined)
  await assert.rejects(worktreeAction(store, record.id, 'delete-branch', yes, guard, proceed))
  assert.match(git(roots[0], 'branch', '--list', record.branch), /mep\//)
})
