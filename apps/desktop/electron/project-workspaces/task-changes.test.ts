// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { MAX_FILES, readUntracked } from './task-changes-files.ts'
import { taskChanges } from './task-changes.ts'

import type { WorktreeRecord } from '../../src/mexerica/project-workspaces/contract.ts'
import type { TestContext } from 'node:test'

const git = (cwd: string, ...args: string[]) =>
  // Use the fixture machine's Git, as the Desktop does. All inputs are test-owned.
  // eslint-disable-next-line sonarjs/no-os-command-from-path
  execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()

const gitAllowingFailure = (cwd: string, ...args: string[]) => {
  try {
    return git(cwd, ...args)
  } catch {
    return ''
  }
}

async function fixture(t: TestContext) {
  const temp = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mep-task-changes-')))

  t.after(() => rm(temp, { recursive: true, force: true }))
  const root = path.join(temp, 'source')
  const worktreeRoot = path.join(temp, 'worktree')

  await mkdir(root)
  git(root, 'init', '-b', 'main')
  git(root, 'config', 'user.name', 'Task Changes Test')
  git(root, 'config', 'user.email', 'task-changes-test@example.invalid')
  await writeFile(path.join(root, 'readme.txt'), 'a b\nbase\n')
  await writeFile(path.join(root, 'old.txt'), 'one\ntwo\n')
  await writeFile(path.join(root, 'binary.dat'), Buffer.from([0, 1, 2, 3]))
  git(root, 'add', '.')
  git(root, 'commit', '-m', 'base')
  const baseCommit = git(root, 'rev-parse', 'HEAD')

  git(root, 'worktree', 'add', '-b', 'mep/task', worktreeRoot, 'main')
  const record: WorktreeRecord = {
    id: randomUUID(),
    sessionId: null,
    runtimeId: 'test-runtime',
    projectId: randomUUID(),
    projectKey: 'project-key',
    repositoryId: 'repository-id',
    sourceRoot: root,
    relativeProjectPath: '',
    worktreeRoot,
    workspacePath: worktreeRoot,
    branch: 'mep/task',
    baseBranch: 'main',
    baseCommit,
    createdAt: 0,
    state: 'ready',
  }

  return { temp, root, worktreeRoot, baseCommit, record }
}

test('reports a modified tracked file with hunks only', async (t) => {
  const { worktreeRoot, baseCommit, record } = await fixture(t)

  await writeFile(path.join(worktreeRoot, 'readme.txt'), 'changed\nbase\n')
  const result = await taskChanges(record, { ignoreWhitespace: false })

  assert.equal(result.state, 'ready')
  if (result.state !== 'ready') return
  assert.equal(result.base, baseCommit)
  assert.equal(result.omittedFiles, 0)
  assert.equal(result.truncated, false)
  assert.equal(result.files.length, 1)
  const [file] = result.files

  assert.equal(file.path, 'readme.txt')
  assert.equal(file.status, 'modified')
  assert.equal(file.additions, 1)
  assert.equal(file.deletions, 1)
  assert.match(file.patch ?? '', /^@@ /)
  assert.match(file.patch ?? '', /-a b\n\+changed/)
  assert.equal(file.patch?.includes('diff --git'), false)
})

/** The person's Git as Git for Windows installs it. */
async function windowsLineEndings(t: TestContext, temp: string) {
  const home = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE }

  t.after(() => {
    for (const [key, value] of Object.entries(home)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  await writeFile(path.join(temp, '.gitconfig'), '[core]\n\tautocrlf = true\n')
  process.env.HOME = temp
  process.env.USERPROFILE = temp
}

test("a file the person's Git wrote with its own line endings shows only the changed line", async (t) => {
  const { temp, worktreeRoot, record } = await fixture(t)
  const file = path.join(worktreeRoot, 'readme.txt')

  await windowsLineEndings(t, temp)
  await rm(file)
  git(worktreeRoot, 'checkout', '--', 'readme.txt')
  assert.equal(await readFile(file, 'utf8'), 'a b\r\nbase\r\n')
  for (const written of ['a b\r\nchanged\r\n', 'a b\nchanged\n', 'a b\r\nchanged\n']) {
    await writeFile(file, written)
    const result = await taskChanges(record, { ignoreWhitespace: false })

    assert.ok(result.state === 'ready')
    assert.deepEqual(
      result.files.map(({ path: name, additions, deletions }) => [name, additions, deletions]),
      [['readme.txt', 1, 1]],
    )
  }
})

test('a file saved with mixed line endings shows only the changed line', async (t) => {
  const { temp, worktreeRoot, record } = await fixture(t)
  const file = path.join(worktreeRoot, 'mixed.txt')

  await writeFile(file, 'one\r\ntwo\nthree\r\n')
  git(worktreeRoot, '-c', 'core.autocrlf=false', 'add', 'mixed.txt')
  git(worktreeRoot, '-c', 'core.autocrlf=false', 'commit', '-m', 'mixed')
  record.baseBranch = 'gone'
  record.baseCommit = git(worktreeRoot, 'rev-parse', 'HEAD')
  await windowsLineEndings(t, temp)
  await writeFile(file, 'one\r\nchanged\nthree\r\n')
  const result = await taskChanges(record, { ignoreWhitespace: false })

  assert.ok(result.state === 'ready')
  assert.deepEqual(
    result.files.map(({ path: name, additions, deletions }) => [name, additions, deletions]),
    [['mixed.txt', 1, 1]],
  )
})

test('reports a staged added tracked file', async (t) => {
  const { worktreeRoot, record } = await fixture(t)

  await writeFile(path.join(worktreeRoot, 'added.txt'), 'first\nsecond\n')
  git(worktreeRoot, 'add', 'added.txt')
  const result = await taskChanges(record, { ignoreWhitespace: false })

  assert.equal(result.state, 'ready')
  if (result.state !== 'ready') return
  const [file] = result.files

  assert.equal(file.path, 'added.txt')
  assert.equal(file.status, 'added')
  assert.equal(file.additions, 2)
  assert.equal(file.deletions, 0)
  assert.match(file.patch ?? '', /^@@ -0,0 \+1,2 @@/)
  assert.match(file.patch ?? '', /\+first\n\+second/)
})

test('synthesizes a patch for an untracked file', async (t) => {
  const { worktreeRoot, record } = await fixture(t)

  await writeFile(path.join(worktreeRoot, 'notes.txt'), 'one\ntwo\n')
  const result = await taskChanges(record, { ignoreWhitespace: false })

  assert.equal(result.state, 'ready')
  if (result.state !== 'ready') return
  const [file] = result.files

  assert.equal(file.path, 'notes.txt')
  assert.equal(file.status, 'added')
  assert.equal(file.additions, 2)
  assert.equal(file.deletions, 0)
  assert.equal(file.patch, '@@ -0,0 +1,2 @@\n+one\n+two\n')
})

test('reports a deleted tracked file', async (t) => {
  const { worktreeRoot, record } = await fixture(t)

  await rm(path.join(worktreeRoot, 'old.txt'))
  const result = await taskChanges(record, { ignoreWhitespace: false })

  assert.equal(result.state, 'ready')
  if (result.state !== 'ready') return
  const [file] = result.files

  assert.equal(file.path, 'old.txt')
  assert.equal(file.status, 'deleted')
  assert.equal(file.additions, 0)
  assert.equal(file.deletions, 2)
  assert.match(file.patch ?? '', /-one\n-two/)
})

test('detects a rename with its previous path', async (t) => {
  const { worktreeRoot, record } = await fixture(t)

  git(worktreeRoot, 'mv', 'old.txt', 'moved.txt')
  await writeFile(path.join(worktreeRoot, 'moved.txt'), 'one\ntwo\nthree\n')
  git(worktreeRoot, 'add', 'moved.txt')
  const result = await taskChanges(record, { ignoreWhitespace: false })

  assert.equal(result.state, 'ready')
  if (result.state !== 'ready') return
  const [file] = result.files

  assert.equal(file.path, 'moved.txt')
  assert.equal(file.previousPath, 'old.txt')
  assert.equal(file.status, 'renamed')
  assert.equal(file.additions, 1)
  assert.equal(file.deletions, 0)
  assert.match(file.patch ?? '', /^@@ /)
})

test('omits binary files', async (t) => {
  const { worktreeRoot, record } = await fixture(t)

  await writeFile(path.join(worktreeRoot, 'binary.dat'), Buffer.from([0, 9, 2, 3]))
  const result = await taskChanges(record, { ignoreWhitespace: false })

  assert.equal(result.state, 'ready')
  if (result.state !== 'ready') return
  const [file] = result.files

  assert.equal(file.path, 'binary.dat')
  assert.equal(file.omitted, 'binary')
  assert.equal(file.patch, undefined)
  assert.equal(file.additions, 0)
  assert.equal(file.deletions, 0)
})

test('marks oversized patches as too large', async (t) => {
  const { worktreeRoot, record } = await fixture(t)

  const content = Array.from({ length: 3101 }, (_, index) => `line ${index}`).join('\n')

  await writeFile(path.join(worktreeRoot, 'big.txt'), `${content}\n`)
  const result = await taskChanges(record, { ignoreWhitespace: false })

  assert.equal(result.state, 'ready')
  if (result.state !== 'ready') return
  const [file] = result.files

  assert.equal(file.path, 'big.txt')
  assert.equal(file.status, 'added')
  assert.equal(file.omitted, 'tooLarge')
  assert.equal(file.patch, undefined)
})

test('marks lockfiles as generated without a patch', async (t) => {
  const { worktreeRoot, record } = await fixture(t)

  await writeFile(path.join(worktreeRoot, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n')
  const result = await taskChanges(record, { ignoreWhitespace: false })

  assert.equal(result.state, 'ready')
  if (result.state !== 'ready') return
  const [file] = result.files

  assert.equal(file.path, 'pnpm-lock.yaml')
  assert.equal(file.omitted, 'generated')
  assert.equal(file.patch, undefined)
  assert.equal(file.additions, 1)
})

test('truncates the file list and counts omitted files', async (t) => {
  const { worktreeRoot, record } = await fixture(t)

  await Promise.all(
    Array.from({ length: MAX_FILES + 5 }, (_, index) =>
      writeFile(path.join(worktreeRoot, `file-${String(index).padStart(3, '0')}.txt`), 'x\n'),
    ),
  )
  const result = await taskChanges(record, { ignoreWhitespace: false })

  assert.equal(result.state, 'ready')
  if (result.state !== 'ready') return
  assert.equal(result.files.length, MAX_FILES)
  assert.equal(result.omittedFiles, 5)
})

test('ignoreWhitespace hides whitespace-only changes', async (t) => {
  const { worktreeRoot, record } = await fixture(t)

  await writeFile(path.join(worktreeRoot, 'readme.txt'), 'a    b\nbase\n')
  const visible = await taskChanges(record, { ignoreWhitespace: false })
  const ignored = await taskChanges(record, { ignoreWhitespace: true })

  assert.equal(visible.state, 'ready')
  assert.equal(ignored.state, 'ready')
  if (visible.state !== 'ready' || ignored.state !== 'ready') return
  assert.equal(visible.files.length, 1)
  assert.equal(ignored.files.length, 0)
})

test('lists an untracked symlink as special without following it', async (t) => {
  const { temp, worktreeRoot, record } = await fixture(t)
  const target = path.join(temp, 'outside.txt')

  await writeFile(target, 'outside secret\n')
  try {
    await symlink(target, path.join(worktreeRoot, 'link.txt'))
  } catch {
    t.skip('symlinks are unavailable on this machine')

    return
  }
  const result = await taskChanges(record, { ignoreWhitespace: false })

  assert.equal(result.state, 'ready')
  if (result.state !== 'ready') return
  const [file] = result.files

  assert.equal(file.path, 'link.txt')
  assert.equal(file.status, 'added')
  assert.equal(file.omitted, 'special')
  assert.equal(file.patch, undefined)
  assert.equal(file.additions, 0)
})

test('falls back to the recorded base commit when the base branch is missing', async (t) => {
  const { worktreeRoot, baseCommit, record } = await fixture(t)

  await writeFile(path.join(worktreeRoot, 'readme.txt'), 'changed\nbase\n')
  const fallback = await taskChanges(
    { ...record, baseBranch: 'missing-branch' },
    { ignoreWhitespace: false },
  )

  assert.equal(fallback.state, 'ready')
  if (fallback.state !== 'ready') return
  assert.equal(fallback.base, baseCommit)
  assert.equal(fallback.files.length, 1)

  const missingBase = await taskChanges(
    { ...record, baseBranch: 'missing-branch', baseCommit: 'not-an-oid' },
    { ignoreWhitespace: false },
  )

  assert.deepEqual(missingBase, { state: 'unavailable', reason: 'no-base' })
})

test('reports busy during a merge conflict', async (t) => {
  const { root, worktreeRoot, record } = await fixture(t)

  await writeFile(path.join(worktreeRoot, 'readme.txt'), 'worktree\n')
  git(worktreeRoot, 'add', 'readme.txt')
  git(worktreeRoot, 'commit', '-m', 'worktree change')
  await writeFile(path.join(root, 'readme.txt'), 'main\n')
  git(root, 'add', 'readme.txt')
  git(root, 'commit', '-m', 'main change')
  gitAllowingFailure(worktreeRoot, 'merge', 'main')

  assert.deepEqual(await taskChanges(record, { ignoreWhitespace: false }), {
    state: 'unavailable',
    reason: 'busy',
  })
})

test('refuses repositories with configured filter drivers', async (t) => {
  const { root, record } = await fixture(t)

  git(root, 'config', 'filter.fixture.smudge', 'exit 1')
  await assert.rejects(taskChanges(record, { ignoreWhitespace: false }), /external filters/)
})

test('returns no absolute paths', async (t) => {
  const { worktreeRoot, record } = await fixture(t)

  await mkdir(path.join(worktreeRoot, 'nested'), { recursive: true })
  git(worktreeRoot, 'mv', 'old.txt', 'nested/moved.txt')
  await writeFile(path.join(worktreeRoot, 'nested', 'new.txt'), 'new\n')
  const result = await taskChanges(record, { ignoreWhitespace: false })

  assert.equal(result.state, 'ready')
  if (result.state !== 'ready') return
  assert.ok(result.files.length >= 2)
  for (const file of result.files) {
    for (const value of [file.path, file.previousPath]) {
      if (value === undefined) continue
      assert.equal(path.isAbsolute(value), false)
      assert.equal(value.startsWith('/'), false)
      assert.equal(/^[a-zA-Z]:[\\/]/.test(value), false)
      assert.equal(value.includes(worktreeRoot), false)
    }
  }
})

test(
  'treats tracked file names as literal pathspecs',
  { skip: process.platform === 'win32' },
  async (t) => {
    const { root, worktreeRoot, record } = await fixture(t)

    await writeFile(path.join(root, ':!old.txt'), 'one\n')
    git(root, 'add', '.')
    git(root, 'commit', '-m', 'star')
    git(worktreeRoot, 'merge', '--ff-only', 'main')
    git(root, 'branch', '-f', 'base-before-star', 'HEAD~1')
    await writeFile(path.join(worktreeRoot, ':!old.txt'), 'two\n')
    await writeFile(path.join(worktreeRoot, 'old.txt'), 'one\nchanged\n')
    const result = await taskChanges(
      { ...record, baseBranch: 'base-before-star' },
      { ignoreWhitespace: false },
    )

    assert.equal(result.state, 'ready')
    if (result.state !== 'ready') return
    const star = result.files.find((file) => file.path === ':!old.txt')

    assert.ok(star?.patch?.includes('+two'))
    assert.ok(result.files.find((file) => file.path === 'old.txt')?.patch?.includes('+changed'))
  },
)

test(
  'does not read through a parent folder replaced by a link',
  { skip: process.platform === 'win32' },
  async (t) => {
    const { temp, worktreeRoot, record } = await fixture(t)
    const outside = path.join(temp, 'outside')

    await mkdir(outside)
    await writeFile(path.join(outside, 'file.txt'), 'outside secret\n')
    await symlink(outside, path.join(worktreeRoot, 'linked'))
    const entry = await readUntracked(worktreeRoot, 'linked/file.txt')

    assert.equal(entry?.omitted, 'special')
    assert.equal(entry?.patch, undefined)
    const result = await taskChanges(record, { ignoreWhitespace: false })

    assert.equal(result.state, 'ready')
    if (result.state !== 'ready') return
    assert.ok(!JSON.stringify(result).includes('outside secret'))
  },
)

test(
  'keeps patches for names with trailing spaces and a real dev/null file',
  { skip: process.platform === 'win32' },
  async (t) => {
    const { root, worktreeRoot, record } = await fixture(t)

    await mkdir(path.join(root, 'dev'))
    await writeFile(path.join(root, 'trail.txt '), 'one\n')
    await writeFile(path.join(root, 'dev', 'null'), 'one\n')
    git(root, 'add', '.')
    git(root, 'commit', '-m', 'odd names')
    git(root, 'branch', '-f', 'odd-base', 'HEAD~1')
    git(worktreeRoot, 'merge', '--ff-only', 'main')
    await writeFile(path.join(worktreeRoot, 'trail.txt '), 'two\n')
    await writeFile(path.join(worktreeRoot, 'dev', 'null'), 'two\n')
    const result = await taskChanges(
      { ...record, baseBranch: 'odd-base' },
      { ignoreWhitespace: false },
    )

    assert.equal(result.state, 'ready')
    if (result.state !== 'ready') return
    for (const name of ['trail.txt ', 'dev/null'])
      assert.ok(result.files.find((file) => file.path === name)?.patch?.includes('+two'), name)
  },
)
