// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  mkdtemp,
  mkdir,
  realpath,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { repository } from './git.ts'
import { managedWorktreePath } from './paths.ts'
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
  // The tests compare whole files: Git for Windows installs with CRLF.
  git(root, 'config', 'core.autocrlf', 'false')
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

test(
  'discard and complete can remove large ignored dependency trees',
  { timeout: 60_000 },
  async (t) => {
    const { root, create, store } = await fixture(t)

    await writeFile(path.join(root, '.gitignore'), 'ignored.txt\nnode_modules/\n')
    git(root, 'commit', '-am', 'ignore dependencies')
    for (const action of ['discard', 'complete'] as const) {
      const record = await create()
      const dependencies = path.join(record.workspacePath, 'node_modules')

      await mkdir(dependencies)
      // Long names, so that listing every file passes the 2 MiB a Git answer may have.
      for (let group = 0; group < 60; group++) {
        const prefix = path.join(dependencies, `${'long-directory-name-'.repeat(10)}${group}`)

        await mkdir(prefix)
        await Promise.all(
          Array.from({ length: 100 }, (_, index) =>
            writeFile(path.join(prefix, `${'long-file-name-'.repeat(13)}${index}.js`), ''),
          ),
        )
      }
      await worktreeAction(store, record.id, action, yes, guard, proceed)
      assert.equal(store.get(record.id).state, 'closed')
      assert.doesNotMatch(
        git(root, 'worktree', 'list', '--porcelain'),
        new RegExp(path.basename(record.worktreeRoot)),
      )
    }
  },
)

test('fast-forward disables signature verification and rejects configured GPG binaries', async (t) => {
  const { temp, root, create, store } = await fixture(t)
  const record = await create()
  const file = path.join(record.workspacePath, 'readme.txt')

  await writeFile(file, 'unsigned change\n')
  git(record.worktreeRoot, 'commit', '-am', 'unsigned change')
  const before = git(root, 'rev-parse', 'HEAD')

  git(root, 'config', 'merge.verifySignatures', 'true')
  for (const option of ['gpg.program', 'gpg.ssh.program', 'gpg.openpgp.program']) {
    git(root, 'config', option, path.join(temp, 'unavailable-gpg'))
    await assert.rejects(
      worktreeAction(store, record.id, 'merge', yes, guard, proceed),
      /external filters/,
    )
    assert.equal(git(root, 'rev-parse', 'HEAD'), before)
    git(root, 'config', '--unset', option)
  }
  assert.equal(await worktreeAction(store, record.id, 'merge', yes, guard, proceed), true)
  assert.equal(git(root, 'rev-parse', 'HEAD'), git(record.worktreeRoot, 'rev-parse', 'HEAD'))
})

test('removes only the selected stale Git registration from a missing checkout', async (t) => {
  const { root, create, store } = await fixture(t)
  const discarded = await create()
  const completed = await create()
  const retained = await create()

  for (const record of [discarded, completed]) await rm(record.worktreeRoot, { recursive: true })
  await store.reconcile(guard)
  assert.equal(await worktreeAction(store, discarded.id, 'discard', yes, guard, proceed), true)
  assert.equal(await worktreeAction(store, completed.id, 'complete', yes, guard, proceed), true)
  assert.equal(store.binding(discarded.sessionId!)?.state, 'closed')
  assert.equal(store.binding(completed.sessionId!)?.sessionId, null)
  const listed = git(root, 'worktree', 'list', '--porcelain')

  assert.doesNotMatch(listed, new RegExp(path.basename(discarded.worktreeRoot)))
  assert.doesNotMatch(listed, new RegExp(path.basename(completed.worktreeRoot)))
  assert.match(listed, new RegExp(path.basename(retained.worktreeRoot)))
  assert.equal(
    await worktreeAction(store, completed.id, 'delete-branch', yes, guard, proceed),
    true,
  )
})

test('discards a stale registration when the managed repository directory is gone', async (t) => {
  const { root, create, store } = await fixture(t)
  const record = await create()
  const parent = path.dirname(record.worktreeRoot)

  await rm(parent, { recursive: true })
  if (process.platform !== 'win32') {
    await symlink(root, parent)
    await assert.rejects(
      worktreeAction(store, record.id, 'discard', yes, guard, proceed),
      /storage identity changed/,
    )
    await rm(parent)
  }
  assert.equal(await worktreeAction(store, record.id, 'discard', yes, guard, proceed), true)
  assert.equal(store.get(record.id).state, 'closed')
  assert.doesNotMatch(
    git(root, 'worktree', 'list', '--porcelain'),
    new RegExp(path.basename(record.worktreeRoot)),
  )
  assert.equal(git(root, 'branch', '--show-current'), 'main')
})

test('opens a corrupt registry for browsing and preserves it when a folder is reauthorized', async (t) => {
  const { create, store, projectPath, directory } = await fixture(t)
  const previous = await create()
  const damaged = '{"projects":['

  await writeFile(path.join(directory, 'registry.json'), damaged)
  assert.deepEqual(store.listForUi(), [])
  assert.throws(() => store.binding(previous.sessionId!), /settings are damaged/)
  await assert.rejects(create(), /authorization expired/)
  const fresh = await store.authorize(projectPath, guard)
  const archive = (await readdir(directory)).find((file) =>
    file.startsWith('registry.json.corrupt-'),
  )

  assert.ok(archive)
  assert.equal(await readFile(path.join(directory, archive), 'utf8'), damaged)
  const current = await store.create(
    {
      projectId: fresh.id,
      sessionId: randomUUID(),
      runtimeId: 'local-runtime',
      branchSlug: 'recovered',
    },
    guard,
  )

  assert.equal(store.get(current.id).state, 'ready')
  assert.equal(await readFile(path.join(previous.workspacePath, 'readme.txt'), 'utf8'), 'base\n')
})

test('failed creation clears its reservation and removes a checkout created before authorization expired', async (t) => {
  const { root, create, store, project } = await fixture(t)
  const sessionId = randomUUID()
  const subdirectory = path.dirname(
    managedWorktreePath(store.directory, project.git!.repositoryId, sessionId),
  )

  git(root, 'config', 'filter.fixture.smudge', 'exit 1')
  await assert.rejects(create(sessionId), /external filters/)
  assert.equal(store.binding(sessionId), undefined)
  assert.deepEqual(store.listForUi(), [])
  assert.deepEqual(await readdir(subdirectory), [])

  git(root, 'config', '--unset', 'filter.fixture.smudge')
  let checks = 0

  await assert.rejects(
    store.create(
      { projectId: project.id, sessionId, runtimeId: 'local-runtime', branchSlug: 'task' },
      () => {
        if (++checks === 3) throw new Error('Authorization expired')
      },
    ),
    /Authorization expired/,
  )
  assert.equal(store.binding(sessionId), undefined)
  assert.deepEqual(store.listForUi(), [])
  assert.deepEqual(await readdir(subdirectory), [])
  assert.equal(git(root, 'branch', '--list', 'mep/*'), '')
  assert.ok(await create(sessionId))
})

for (const action of ['complete', 'discard'] as const) {
  test(`${action} checks ignored notes and generated files before removing a copy`, async (t) => {
    const { store, create } = await fixture(t)
    const record = await create()
    const note = path.join(record.worktreeRoot, 'ignored.txt')
    const generated = path.join(record.worktreeRoot, 'build')
    const output = path.join(generated, 'output.txt')
    const excludes = git(
      record.worktreeRoot,
      'rev-parse',
      '--path-format=absolute',
      '--git-path',
      'info/exclude',
    )

    await writeFile(excludes, 'build/\n')
    await mkdir(generated)
    await writeFile(note, 'note one')
    await writeFile(output, 'output one')
    assert.equal(
      await worktreeAction(
        store,
        record.id,
        action,
        async (status) => {
          assert.equal(status.ignored, 2)

          return false
        },
        guard,
        proceed,
      ),
      false,
    )
    assert.equal(await readFile(note, 'utf8'), 'note one')
    assert.equal(await readFile(output, 'utf8'), 'output one')

    await assert.rejects(
      worktreeAction(
        store,
        record.id,
        action,
        async () => {
          await writeFile(output, 'output two')

          return true
        },
        guard,
        proceed,
      ),
      /Local files changed during confirmation/,
    )
    assert.equal(store.get(record.id).state, 'ready')
    assert.equal(await readFile(output, 'utf8'), 'output two')
  })
}
