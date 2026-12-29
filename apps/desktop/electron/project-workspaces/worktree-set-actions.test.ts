// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, writeFileSync } from 'node:fs'
import { readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { test } from 'node:test'

import { worktreeAction } from './worktree-actions.ts'
import { fixture, git, guard } from './worktree-set-fixture.ts'

import type {
  SetActionAuthorize,
  SetActionMaintain,
  SetMemberStatus,
} from './worktree-set-actions.ts'

const maintain: SetActionMaintain = (_record, _target, run) => run()
const confirm: SetActionAuthorize = () => Promise.resolve(true)
const allow = () => Promise.resolve(true)
const worktreeCount = (root: string) =>
  git(root, 'worktree', 'list', '--porcelain')
    .split('\n')
    .filter((line) => line.startsWith('worktree ')).length

async function commitFile(root: string, name: string, content: string) {
  await writeFile(path.join(root, name), content)
  git(root, 'add', name)
  git(root, 'commit', '-m', `add ${name}`)
}

test('setStatus lists every member and reports closed members as closed', async (t) => {
  const { store, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])
  const initial = await store.setStatus(set.id)

  assert.equal(initial.set.id, set.id)
  assert.deepEqual(
    initial.members.map((member) => member.id),
    set.members.map((member) => member.id),
  )
  for (const member of initial.members) {
    assert.equal(member.closed, false)
    assert.equal(member.status.branch, set.branch)
    assert.equal(member.status.dirty, false)
    assert.equal(member.status.ahead, 0)
  }
  await writeFile(path.join(set.members[1].workspacePath, 'dirty.txt'), 'dirty')
  const changed = await store.setStatus(set.id)

  assert.equal(changed.members[0].status.dirty, false)
  assert.equal(changed.members[1].status.dirty, true)
  await store.setAction(set.id, 'discard', confirm, guard, maintain)
  const closed = await store.setStatus(set.id)

  assert.equal(
    closed.members.every((member) => member.closed),
    true,
  )
  assert.equal(closed.set.closedAt !== undefined, true)
})

test('complete is blocked when only one member is dirty and nothing is removed', async (t) => {
  const { store, roots, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])
  let calls = 0
  const counting: SetActionAuthorize = () => {
    calls += 1

    return Promise.resolve(true)
  }

  await writeFile(path.join(set.members[1].workspacePath, 'dirty.txt'), 'dirty')
  await assert.rejects(
    store.setAction(set.id, 'complete', counting, guard, maintain),
    (error: unknown) =>
      error instanceof Error &&
      error.message.includes(projects[1].id) &&
      !error.message.includes(roots[1]),
  )
  assert.equal(calls, 0)
  for (const root of roots.slice(0, 2)) assert.equal(worktreeCount(root), 2)
  for (const member of set.members) {
    assert.equal(store.get(member.id).state, 'ready')
    assert.equal(existsSync(member.worktreeRoot), true)
  }
})

test('complete is blocked when only one member has unmerged commits', async (t) => {
  const { store, roots, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])

  await commitFile(set.members[1].worktreeRoot, 'ahead.txt', 'ahead\n')
  let calls = 0

  await assert.rejects(
    store.setAction(
      set.id,
      'complete',
      () => {
        calls += 1

        return Promise.resolve(true)
      },
      guard,
      maintain,
    ),
    (error: unknown) => error instanceof Error && error.message.includes(projects[1].id),
  )
  assert.equal(calls, 0)
  for (const root of roots.slice(0, 2)) assert.equal(worktreeCount(root), 2)
  for (const member of set.members) {
    assert.equal(store.get(member.id).state, 'ready')
    assert.equal(existsSync(member.worktreeRoot), true)
  }
})

test('complete removes every member after each branch is merged into main', async (t) => {
  const { store, roots, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])

  for (const [index, member] of set.members.entries()) {
    await commitFile(member.worktreeRoot, `feature-${index}.txt`, `feature ${index}\n`)
    assert.equal(await worktreeAction(store, member.id, 'merge', allow, guard, maintain), true)
  }
  let seen: SetMemberStatus[] = []
  let calls = 0
  const authorize: SetActionAuthorize = (statuses) => {
    calls += 1
    seen = statuses

    return Promise.resolve(true)
  }

  assert.equal(await store.setAction(set.id, 'complete', authorize, guard, maintain), true)
  assert.equal(calls, 1)
  assert.equal(seen.length, 2)
  assert.equal(
    seen.every((entry) => entry.status.ahead === 0),
    true,
  )
  assert.equal(
    seen.every((entry) => entry.status.dirty === false),
    true,
  )
  for (const member of set.members) {
    assert.equal(store.get(member.id).state, 'closed')
    assert.equal(existsSync(member.worktreeRoot), false)
  }
  assert.equal(existsSync(set.root), false)
  for (const [index, root] of roots.slice(0, 2).entries()) {
    assert.equal(worktreeCount(root), 1)
    assert.match(git(root, 'branch', '--list', set.branch), new RegExp(set.branch))
    assert.equal(git(root, 'rev-parse', 'main'), git(root, 'rev-parse', `refs/heads/${set.branch}`))
    assert.equal(git(root, 'show', `main:feature-${index}.txt`), `feature ${index}`)
  }
  assert.equal(typeof store.getSet(set.id).closedAt, 'number')
})

test('discard changes nothing when the person does not confirm', async (t) => {
  const { store, roots, projects, createSet } = await fixture(t)
  const sessionId = randomUUID()
  const set = await createSet([projects[0].id, projects[1].id], sessionId)

  await writeFile(path.join(set.members[1].workspacePath, 'dirty.txt'), 'dirty')
  let seen: SetMemberStatus[] = []

  assert.equal(
    await store.setAction(
      set.id,
      'discard',
      (statuses) => {
        seen = statuses

        return Promise.resolve(false)
      },
      guard,
      maintain,
    ),
    false,
  )
  assert.equal(seen.length, 2)
  assert.equal(
    seen.some((entry) => entry.status.dirty),
    true,
  )
  assert.equal(store.getSet(set.id).closedAt, undefined)
  for (const root of roots.slice(0, 2)) assert.equal(worktreeCount(root), 2)
  for (const member of set.members) {
    assert.equal(store.get(member.id).state, 'ready')
    assert.equal(existsSync(member.worktreeRoot), true)
  }
})

test('discard removes all member checkouts including a dirty one when confirmed', async (t) => {
  const { store, roots, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])

  await writeFile(path.join(set.members[1].workspacePath, 'dirty.txt'), 'dirty')
  assert.equal(await store.setAction(set.id, 'discard', confirm, guard, maintain), true)
  for (const member of set.members) {
    assert.equal(store.get(member.id).state, 'closed')
    assert.equal(existsSync(member.worktreeRoot), false)
  }
  assert.equal(existsSync(set.root), false)
  for (const root of roots.slice(0, 2)) {
    assert.equal(worktreeCount(root), 1)
    assert.match(git(root, 'branch', '--list', set.branch), new RegExp(set.branch))
    assert.equal(git(root, 'log', '--oneline').split('\n').length, 1)
  }
  assert.equal(typeof store.getSet(set.id).closedAt, 'number')
})

test('discard reports the folders actually removed before a late change stops it', async (t) => {
  const { store, roots, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])
  const [first, second] = set.members
  let calls = 0
  const changingGuard = () => {
    calls += 1
    if (calls === 3) writeFileSync(path.join(second.workspacePath, 'late.txt'), 'late')
  }

  const removal = await store.setAction(set.id, 'discard', confirm, changingGuard, maintain)

  assert.deepEqual(removal, { removedFolders: ['one'], stoppedAt: 'two' })
  assert.equal(store.get(first.id).state, 'closed')
  assert.equal(existsSync(first.worktreeRoot), false)
  assert.equal(worktreeCount(roots[0]), 1)
  assert.equal(store.get(second.id).state, 'ready')
  assert.equal(await readFile(path.join(second.workspacePath, 'late.txt'), 'utf8'), 'late')
  assert.equal(worktreeCount(roots[1]), 2)
  assert.equal(store.getSet(set.id).closedAt, undefined)
  assert.deepEqual(
    (await store.setStatus(set.id)).members.map((member) => member.closed),
    [true, false],
  )
  assert.equal(await store.setAction(set.id, 'discard', confirm, guard, maintain), true)
  assert.equal(existsSync(second.worktreeRoot), false)
})

test('a closed set releases its session for new copies and worktrees', async (t) => {
  const { store, projects, createSet } = await fixture(t)
  const sessionId = randomUUID()
  const set = await createSet([projects[0].id, projects[1].id], sessionId)

  assert.equal(await store.setAction(set.id, 'discard', confirm, guard, maintain), true)
  assert.equal(typeof store.getSet(set.id).closedAt, 'number')
  const next = await createSet([projects[0].id, projects[1].id], sessionId, 'again')

  assert.notEqual(next.id, set.id)
  const singleSession = randomUUID()
  const other = await createSet([projects[0].id, projects[2].id], singleSession)

  assert.equal(await store.setAction(other.id, 'discard', confirm, guard, maintain), true)
  const single = await store.create(
    {
      projectId: projects[2].id,
      sessionId: singleSession,
      runtimeId: 'local-runtime',
      branchSlug: 'single',
    },
    guard,
  )

  assert.equal(single.state, 'ready')
})

test('closing a member of an open set is refused', async (t) => {
  const { store, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])
  const member = set.members[0]

  await assert.rejects(
    worktreeAction(store, member.id, 'close', allow, guard, maintain),
    /set members cannot be detached/i,
  )
  assert.equal(store.get(member.id).state, 'ready')
  assert.equal(store.get(member.id).sessionId, set.sessionId)
})

test('finishing or discarding one member of an open set is refused, merge still works', async (t) => {
  const { store, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])
  const [member, other] = set.members

  for (const action of ['complete', 'discard'] as const)
    await assert.rejects(
      worktreeAction(store, member.id, action, allow, guard, maintain),
      /cannot be finished or discarded individually/,
    )
  assert.equal(store.get(member.id).state, 'ready')
  assert.equal(existsSync(member.worktreeRoot), true)
  await commitFile(other.worktreeRoot, 'member.txt', 'member\n')
  assert.equal(await worktreeAction(store, other.id, 'merge', allow, guard, maintain), true)
  assert.equal((await store.setStatus(set.id)).members[1].status.ahead, 0)
})

test('discard closes a set whose member folder was deleted outside the app', async (t) => {
  const { store, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])

  await rm(set.members[1].worktreeRoot, { recursive: true, force: true })
  assert.equal(await store.setAction(set.id, 'discard', confirm, guard, maintain), true)
  const status = await store.setStatus(set.id)

  assert.equal(
    status.members.every((member) => member.closed),
    true,
  )
  assert.notEqual(status.set.closedAt, undefined)
})

test('discard keeps a member whose file content changed after confirmation with the same counts', async (t) => {
  const { store, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])
  const second = set.members[1]
  const file = path.join(second.workspacePath, 'notes.txt')

  writeFileSync(file, 'first draft')
  const editing: SetActionAuthorize = () => {
    writeFileSync(file, 'second draft')

    return Promise.resolve(true)
  }

  await assert.rejects(
    store.setAction(set.id, 'discard', editing, guard, maintain),
    (error: unknown) => error instanceof Error && error.message.includes(projects[1].id),
  )
  assert.equal(store.get(second.id).state, 'ready')
  assert.equal(store.get(set.members[0].id).state, 'ready')
  assert.equal(existsSync(file), true)
})

test('only finish and discard run as set actions', async (t) => {
  const { store, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])

  await assert.rejects(
    store.setAction(set.id, 'merge' as never, confirm, guard, maintain),
    /Invalid workspace set action/,
  )
})

test('set finish and discard remove the set root only when it is empty', async (t) => {
  const { store, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])
  const extra = path.join(set.root, 'keep.txt')

  writeFileSync(extra, 'keep')
  assert.equal(await store.setAction(set.id, 'discard', confirm, guard, maintain), true)
  assert.equal(existsSync(set.root), true)
  assert.equal(existsSync(extra), true)
})

test('finish identifies the only folder with ignored files, and cancellation keeps the set', async (t) => {
  const { store, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])
  const second = set.members[1].worktreeRoot
  const excludes = git(second, 'rev-parse', '--path-format=absolute', '--git-path', 'info/exclude')
  const note = path.join(second, 'note.txt')

  await writeFile(excludes, 'note.txt\n')
  await writeFile(note, 'draft')
  assert.equal(
    await store.setAction(
      set.id,
      'complete',
      async (statuses) => {
        assert.deepEqual(
          statuses.map(({ status }) => status.ignored),
          [0, 1],
        )

        return false
      },
      guard,
      maintain,
    ),
    false,
  )
  assert.equal(await readFile(note, 'utf8'), 'draft')
  assert.equal(store.getSet(set.id).closedAt, undefined)
})

test('an unavailable second folder prevents removing the first', async (t) => {
  const { store, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])
  const [first, second] = set.members
  const stillInUse: SetActionMaintain = (record, _target, run) =>
    record.id === second.id ? Promise.reject(new Error('In use')) : run()

  await assert.rejects(store.setAction(set.id, 'discard', confirm, guard, stillInUse), /In use/)
  assert.equal(store.get(first.id).state, 'ready')
  assert.equal(store.get(second.id).state, 'ready')
  assert.equal(existsSync(first.worktreeRoot), true)
})
