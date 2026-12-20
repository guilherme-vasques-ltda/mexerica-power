// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { mkdtemp, mkdir, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { validRegistry } from './registry.ts'
import { JsonStore, object } from './store.ts'
import { Worktrees } from './worktrees.ts'

import type { TestContext } from 'node:test'

const guard = () => {}
const git = (cwd: string, ...args: string[]) =>
  // Use the fixture machine's Git, as the Desktop does. All inputs are test-owned.
  // eslint-disable-next-line sonarjs/no-os-command-from-path
  execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()

async function makeRepo(temp: string, name: string) {
  const root = path.join(temp, name)

  await mkdir(root, { recursive: true })
  git(root, 'init', '-b', 'main')
  git(root, 'config', 'user.name', 'Workspace Set Test')
  git(root, 'config', 'user.email', 'workspace-set-test@example.invalid')
  await writeFile(path.join(root, 'readme.txt'), `${name}\n`)
  git(root, 'add', '.')
  git(root, 'commit', '-m', 'base')

  return root
}

async function fixture(t: TestContext) {
  const temp = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mep-worktree-sets-')))
  const directory = path.join(temp, 'app-data', 'scope')

  t.after(() => rm(temp, { recursive: true, force: true }))
  const store = new Worktrees(directory)
  const roots = await Promise.all(['one', 'two', 'three'].map((name) => makeRepo(temp, name)))
  const projects = await Promise.all(roots.map((root) => store.authorize(root, guard)))
  const createSet = (
    projectIds: string[],
    sessionId = randomUUID(),
    branchSlug = 'task',
    runGuard = guard,
  ) => store.createSet({ projectIds, sessionId, runtimeId: 'local-runtime', branchSlug }, runGuard)

  return { temp, directory, store, roots, projects, createSet }
}

test('loads an old v1 registry without sets and still creates single worktrees', async (t) => {
  const { directory, projects } = await fixture(t)
  const registryPath = path.join(directory, 'registry.json')
  const old = JSON.parse(await readFile(registryPath, 'utf8')) as Record<string, unknown>

  assert.equal(old.version, 1)
  assert.equal('sets' in old, false)
  assert.equal(validRegistry(old), true)
  const reopened = new Worktrees(directory)
  const created = await reopened.create(
    {
      projectId: projects[0].id,
      sessionId: randomUUID(),
      runtimeId: 'local-runtime',
      branchSlug: 'task',
    },
    guard,
  )

  assert.equal(created.state, 'ready')
  assert.ok(created.branch.startsWith('mep/task-'))
  assert.equal(reopened.listSets().length, 0)
})

test('creates two-member and three-member sets on one shared branch and persists them', async (t) => {
  const { directory, store, projects, createSet } = await fixture(t)
  const sessionId = randomUUID()
  const threeSessionId = randomUUID()
  const two = await createSet([projects[0].id, projects[1].id], sessionId)
  const three = await createSet([projects[0].id, projects[1].id, projects[2].id], threeSessionId)

  for (const [set, projectList] of [
    [two, projects.slice(0, 2)],
    [three, projects],
  ] as const) {
    assert.equal(set.sessionId, projectList.length === 2 ? sessionId : threeSessionId)
    assert.equal(set.members.length, projectList.length)
    assert.equal(set.branch, `mep/task-${set.id.slice(0, 8)}`)
    assert.equal(set.branch, set.members[0].branch)
    assert.equal(new Set(set.members.map((member) => member.id)).size, set.members.length)
    for (const [index, member] of set.members.entries()) {
      assert.equal(member.projectId, projectList[index].id)
      assert.equal(member.sessionId, set.sessionId)
      assert.equal(member.state, 'ready')
      assert.equal(member.branch, set.branch)
      assert.equal(git(member.worktreeRoot, 'branch', '--show-current'), set.branch)
      assert.equal(
        member.worktreeRoot,
        path.join(directory, 'worktrees', member.repositoryId, member.id),
      )
    }
  }
  assert.equal(new Set(two.members.map((member) => member.worktreeRoot)).size, 2)
  assert.equal(store.binding(sessionId), undefined)
  assert.equal(store.getSet(two.id).id, two.id)
  const reopened = new Worktrees(directory)

  assert.deepEqual(reopened.listSets(), store.listSets())
  assert.equal(reopened.getSet(three.id).members.length, 3)
})

type OldRegistry = {
  version: 1
  projects: { revoked?: boolean }[]
  worktrees: unknown[]
  bindings: unknown[]
}

const oldValid = (value: unknown): value is OldRegistry =>
  object(value) &&
  value.version === 1 &&
  Array.isArray(value.projects) &&
  Array.isArray(value.worktrees) &&
  Array.isArray(value.bindings)

test('a v1 registry with sets passes the old validation shape and keeps the field', async (t) => {
  const { directory, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])
  const registryPath = path.join(directory, 'registry.json')
  const saved = JSON.parse(await readFile(registryPath, 'utf8')) as {
    version: 1
    projects: unknown[]
    worktrees: unknown[]
    bindings: unknown[]
    sets?: unknown[]
  }

  assert.equal(oldValid(saved), true)
  assert.equal(validRegistry(saved), true)
  assert.equal(saved.sets?.length, 1)
  const oldStore = new JsonStore<OldRegistry>(
    registryPath,
    () => ({ version: 1, projects: [], worktrees: [], bindings: [] }),
    oldValid,
  )

  oldStore.update((data) => {
    data.projects = data.projects.slice()
  })
  const after = JSON.parse(await readFile(registryPath, 'utf8')) as { sets?: unknown[] }

  assert.equal(after.sets?.length, 1)
  assert.equal(validRegistry(after), true)
  assert.equal(new Worktrees(directory).getSet(set.id).members.length, 2)
})

test('a failure on a later repository rolls back earlier checkouts and branches', async (t) => {
  const { store, roots, projects, createSet } = await fixture(t)
  const second = roots[1]

  git(second, 'config', 'filter.fixture.smudge', 'exit 1')
  await assert.rejects(
    createSet([projects[0].id, projects[1].id]),
    (error: unknown) =>
      error instanceof Error &&
      error.message.includes(projects[1].id) &&
      !error.message.includes(roots[0]),
  )
  assert.equal(git(roots[0], 'branch', '--list', 'mep/*'), '')
  assert.equal(
    git(roots[0], 'worktree', 'list', '--porcelain')
      .split('\n')
      .filter((line) => line.startsWith('worktree ')).length,
    1,
  )
  const storage = path.join(store.directory, 'worktrees')

  for (const repository of await readdir(storage))
    assert.deepEqual(await readdir(path.join(storage, repository)), [])
  assert.equal(store.listSets().length, 0)
  assert.deepEqual(store.listForUi(), [])
  const registry = JSON.parse(
    await readFile(path.join(store.directory, 'registry.json'), 'utf8'),
  ) as { worktrees?: unknown[]; sets?: unknown[] }

  assert.equal(registry.worktrees?.length ?? 0, 0)
  assert.equal(registry.sets?.length ?? 0, 0)
})

test('a failed rollback leaves the earlier member marked missing and still rethrows', async (t) => {
  const { store, roots, projects } = await fixture(t)

  git(roots[1], 'config', 'filter.fixture.smudge', 'exit 1')
  let checks = 0

  await assert.rejects(
    store.createSet(
      {
        projectIds: [projects[0].id, projects[1].id],
        sessionId: randomUUID(),
        runtimeId: 'local-runtime',
        branchSlug: 'task',
      },
      () => {
        checks += 1
        if (checks === 3) {
          const member = store.registry.read().worktrees[0]

          writeFileSync(path.join(member.workspacePath, 'dirty.txt'), 'dirty')
        }
      },
    ),
    (error: unknown) => error instanceof Error && error.message.includes(projects[1].id),
  )
  const remaining = store.listForUi()

  assert.equal(remaining.length, 1)
  assert.equal(remaining[0].projectId, projects[0].id)
  assert.equal(remaining[0].state, 'missing')
  assert.equal(store.listSets().length, 0)
})

test('rejects the same repository twice without touching the worktree storage', async (t) => {
  const { roots, store, projects, createSet } = await fixture(t)
  const subfolder = path.join(roots[0], 'sub')

  await mkdir(subfolder)
  const subProject = await store.authorize(subfolder, guard)

  await assert.rejects(createSet([projects[0].id, subProject.id]), /repositories must be distinct/)
  await assert.rejects(readdir(path.join(store.directory, 'worktrees')))
  assert.equal(git(roots[0], 'branch', '--list', 'mep/*'), '')
  assert.equal(store.listSets().length, 0)
})

test('rejects invalid project counts, duplicate projects and an occupied session', async (t) => {
  const { store, projects, createSet } = await fixture(t)

  await assert.rejects(createSet([projects[0].id]), /between 2 and 20/)
  await assert.rejects(
    createSet(Array.from({ length: 21 }, () => randomUUID())),
    /between 2 and 20/,
  )
  await assert.rejects(createSet([projects[0].id, projects[0].id]), /must be distinct/)
  const sessionId = randomUUID()

  await store.create(
    {
      projectId: projects[0].id,
      sessionId,
      runtimeId: 'local-runtime',
      branchSlug: 'task',
    },
    guard,
  )
  await assert.rejects(
    createSet([projects[0].id, projects[1].id], sessionId),
    /already has a worktree/,
  )
  const occupied = randomUUID()

  await createSet([projects[0].id, projects[1].id], occupied)
  await assert.rejects(
    createSet([projects[0].id, projects[1].id], occupied),
    /already has a worktree/,
  )
})

test('a set whose member record is gone still loads and lists the members that remain', async (t) => {
  const { directory, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])
  const file = path.join(directory, 'registry.json')
  const registry = JSON.parse(await readFile(file, 'utf8')) as {
    sets: { members: string[] }[]
  }

  registry.sets[0].members[1] = randomUUID()
  assert.equal(validRegistry(registry), true)
  await writeFile(file, JSON.stringify(registry))
  const reopened = new Worktrees(directory)

  assert.deepEqual(
    reopened.getSet(set.id).members.map((member) => member.id),
    [set.members[0].id],
  )
})

test('a conversation that owns a set cannot also create a single worktree', async (t) => {
  const { store, projects, createSet } = await fixture(t)
  const sessionId = randomUUID()

  await createSet([projects[0].id, projects[1].id], sessionId)
  await assert.rejects(
    store.create(
      { projectId: projects[2].id, sessionId, runtimeId: 'local-runtime', branchSlug: 'task' },
      guard,
    ),
    /already has a worktree/,
  )
})
