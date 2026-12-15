// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, realpath, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { repository } from './git.ts'
import { worktreeAction } from './worktree-actions.ts'
import { Worktrees } from './worktrees.ts'

import type { TestContext } from 'node:test'

const guard = () => {}
const yes = () => Promise.resolve(true)
const proceed = <T>(_: unknown, _target: string | undefined, run: () => Promise<T>) => run()
const git = (cwd: string, ...args: string[]) =>
  // Use the fixture machine's Git, as the Desktop does. All inputs are test-owned.
  // eslint-disable-next-line sonarjs/no-os-command-from-path
  execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()

async function fixture(t: TestContext) {
  const temp = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mep-worktrees-')))

  t.after(() => rm(temp, { recursive: true, force: true }))
  const root = path.join(temp, 'source')
  const projectPath = path.join(root, 'apps', 'site')

  await mkdir(projectPath, { recursive: true })
  git(root, 'init', '-b', 'main')
  git(root, 'config', 'user.name', 'Worktree Test')
  git(root, 'config', 'user.email', 'worktree-test@example.invalid')
  await writeFile(path.join(projectPath, 'readme.txt'), 'base\n')
  await writeFile(path.join(root, '.gitignore'), 'ignored.txt\n')
  git(root, 'add', '.')
  git(root, 'commit', '-m', 'base')
  const directory = path.join(temp, 'app-data', 'scope')
  const store = new Worktrees(directory)
  const project = await store.authorize(projectPath, guard)
  const create = (sessionId = randomUUID()) =>
    store.create(
      {
        projectId: project.id,
        sessionId,
        runtimeId: 'local-runtime',
        branchSlug: 'task',
      },
      guard,
    )

  return { temp, root, projectPath, store, directory, project, create }
}

test('creates isolated monorepo worktrees and serializes simultaneous conversation reservations', async (t) => {
  const { root, store, project, create } = await fixture(t)
  const sessionId = randomUUID()
  const races = await Promise.allSettled([create(sessionId), create(sessionId)])

  assert.equal(races.filter((run) => run.status === 'fulfilled').length, 1)
  const first = store.binding(sessionId)!
  const second = await create()

  assert.notEqual(first.workspacePath, second.workspacePath)
  assert.equal(first.branch, git(first.worktreeRoot, 'branch', '--show-current'))
  assert.equal(first.baseCommit, git(root, 'rev-parse', 'HEAD'))
  assert.equal((await repository(first.workspacePath))?.projectKey, project.projectKey)
  assert.equal((await repository(second.workspacePath))?.projectKey, project.projectKey)
  await writeFile(path.join(first.workspacePath, 'untracked.txt'), 'one')
  assert.equal((await store.readStatus(first)).untracked, 1)
  assert.equal((await store.readStatus(second)).untracked, 0)
})

test('fast-forwards the verified base, then removes only the integrated worktree', async (t) => {
  const { temp, root, store, create } = await fixture(t)
  const record = await create()
  const external = path.join(temp, 'external')

  git(root, 'worktree', 'add', '-b', 'external', external)
  const filename = path.join(record.workspacePath, 'readme.txt')

  await writeFile(filename, 'feature\n')
  git(record.worktreeRoot, 'add', '.')
  assert.equal((await store.readStatus(record)).staged, 1)
  git(record.worktreeRoot, 'commit', '-m', 'feature')
  assert.equal((await store.readStatus(record)).ahead, 1)
  await writeFile(path.join(root, 'base-dirty.txt'), 'dirty')
  await assert.rejects(
    worktreeAction(store, record.id, 'merge', yes, guard, proceed),
    /local changes/,
  )
  await rm(path.join(root, 'base-dirty.txt'))
  assert.equal(await worktreeAction(store, record.id, 'merge', yes, guard, proceed), true)
  assert.equal(git(root, 'rev-parse', 'HEAD'), git(record.worktreeRoot, 'rev-parse', 'HEAD'))
  assert.equal(await worktreeAction(store, record.id, 'complete', yes, guard, proceed), true)
  assert.equal(store.get(record.id).state, 'closed')
  assert.equal(git(external, 'branch', '--show-current'), 'external')
  assert.equal(git(root, 'branch', '--show-current'), 'main')
  assert.equal(git(root, 'branch', '--list', record.branch).trim(), record.branch)
  assert.equal(await worktreeAction(store, record.id, 'delete-branch', yes, guard, proceed), true)
  assert.equal(git(root, 'branch', '--list', record.branch), '')
})

test('reports divergence and conflict, aborts safely, then rebases cleanly', async (t) => {
  const { root, projectPath, store, create } = await fixture(t)
  const record = await create()
  const file = path.join(record.workspacePath, 'readme.txt')

  await writeFile(file, 'worktree\n')
  git(record.worktreeRoot, 'commit', '-am', 'worktree')
  await writeFile(path.join(projectPath, 'readme.txt'), 'main\n')
  git(root, 'commit', '-am', 'main')
  const before = await store.readStatus(record)

  assert.equal(before.behind, 1)
  assert.equal(before.ahead, 1)
  assert.equal(await worktreeAction(store, record.id, 'rebase', yes, guard, proceed), true)
  const conflict = await store.readStatus(record)

  assert.equal(conflict.operation, 'rebase')
  assert.deepEqual(conflict.conflicts, ['apps/site/readme.txt'])
  await assert.rejects(worktreeAction(store, record.id, 'discard', yes, guard, proceed))
  await worktreeAction(store, record.id, 'abort', yes, guard, proceed)
  assert.equal(await readFile(file, 'utf8'), 'worktree\n')

  git(record.worktreeRoot, 'reset', '--hard', record.baseCommit)
  await writeFile(path.join(record.workspacePath, 'feature.txt'), 'another file\n')
  git(record.worktreeRoot, 'add', '.')
  git(record.worktreeRoot, 'commit', '-m', 'feature')
  assert.equal(await worktreeAction(store, record.id, 'rebase', yes, guard, proceed), true)
  const after = await store.readStatus(record)

  assert.equal(after.behind, 0)
  assert.equal(after.ahead, 1)
  assert.equal(after.operation, null)
})

test('discard captures dirty and ignored files and invalidates confirmation if the files change', async (t) => {
  const { store, create } = await fixture(t)
  const record = await create()
  const dirty = path.join(record.workspacePath, 'readme.txt')

  await writeFile(dirty, 'before\n')
  await writeFile(path.join(record.workspacePath, 'ignored.txt'), 'ignored')
  await assert.rejects(
    worktreeAction(
      store,
      record.id,
      'discard',
      async (status) => {
        assert.equal(status.modified, 1)
        assert.equal(status.ignored, 1)
        await writeFile(dirty, 'after\n')

        return true
      },
      guard,
      proceed,
    ),
    /changed/,
  )
  assert.equal(
    await worktreeAction(store, record.id, 'discard', () => Promise.resolve(false), guard, proceed),
    false,
  )
  assert.equal(await readFile(dirty, 'utf8'), 'after\n')
  assert.equal(await worktreeAction(store, record.id, 'discard', yes, guard, proceed), true)
  await assert.rejects(readFile(dirty))
})

test('reconciles an incomplete checkout, blocks a detached conversation, and marks missing directories', async (t) => {
  const { store, directory, create, project, root } = await fixture(t)
  const record = await create()

  store.patch(record.id, { state: 'creating', identity: null })
  const reopened = new Worktrees(directory)

  await reopened.reconcile(guard)
  assert.equal(reopened.get(record.id).state, 'ready')
  await worktreeAction(reopened, record.id, 'close', yes, guard, proceed)
  assert.equal(reopened.binding(record.sessionId!)?.sessionId, null)
  const newSession = randomUUID()
  const attached = await reopened.attach(
    { id: record.id, projectId: project.id, sessionId: newSession, runtimeId: 'local-runtime' },
    guard,
  )

  assert.equal(attached.sessionId, newSession)
  assert.equal(reopened.binding(record.sessionId!)?.id, attached.id)
  await assert.rejects(
    reopened.attach(
      { id: record.id, projectId: project.id, sessionId: randomUUID(), runtimeId: 'local-runtime' },
      guard,
    ),
  )
  git(root, 'worktree', 'remove', record.worktreeRoot)
  await reopened.reconcile(guard)
  assert.equal(reopened.get(record.id).state, 'missing')
  await assert.rejects(reopened.effective(record.id))
})

test('refuses Git configurations with executable filters before checkout', async (t) => {
  const { root, projectPath, create } = await fixture(t)

  git(root, 'config', 'filter.fixture.smudge', 'exit 1')
  await assert.rejects(create(), /external filters/)
  assert.equal(await readFile(path.join(projectPath, 'readme.txt'), 'utf8'), 'base\n')
})

test('revocation blocks previously authorized worktrees until their source is picked again', async (t) => {
  const { store, create, project, projectPath } = await fixture(t)
  const record = await create()

  await assert.rejects(store.authorize(record.workspacePath, guard), /source project/)
  store.revokeProject(project.id)
  assert.equal(await store.findProject(projectPath), null)
  await assert.rejects(store.effective(record.id), /authorization/)
  const granted = await store.authorize(projectPath, guard)

  assert.equal(granted.id, project.id)
  assert.equal(await store.effective(record.id), record.workspacePath)
})
