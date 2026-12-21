// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { validRegistry } from './registry.ts'
import { validateSetTurn } from './set-turn.ts'
import { fixture, git, guard, makeRepo } from './worktree-set-fixture.ts'
import { Worktrees } from './worktrees.ts'

import type { TestContext } from 'node:test'

async function folderFixture(t: TestContext) {
  const temp = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mep-folder-sets-')))
  const directory = path.join(temp, 'app-data', 'scope')
  const parent = path.join(temp, 'project')

  t.after(() => rm(temp, { recursive: true, force: true }))
  await mkdir(parent)
  const store = new Worktrees(directory)
  const project = await store.authorize(parent, guard)

  return { temp, directory, parent, store, project }
}

test('projectRepositories lists only direct Git repository folders sorted by name', async (t) => {
  const { temp, parent, store, project } = await folderFixture(t)

  await makeRepo(parent, 'zeta')
  await makeRepo(parent, 'alpha')
  await makeRepo(parent, 'beta')
  await mkdir(path.join(parent, 'plain'))
  await makeRepo(path.join(parent, '.hidden'), 'repo')
  await makeRepo(path.join(parent, 'plain'), 'nested')
  const outside = await makeRepo(temp, 'outside')

  if (process.platform !== 'win32') await symlink(outside, path.join(parent, 'linked'))
  const bare = path.join(parent, 'empty')

  await mkdir(bare)
  git(bare, 'init', '-b', 'main')
  assert.deepEqual(await store.projectRepositories(project.id), [
    { name: 'alpha', branch: 'main' },
    { name: 'beta', branch: 'main' },
    { name: 'zeta', branch: 'main' },
  ])
})

test('projectRepositories returns at most 20 folders', async (t) => {
  const { parent, store, project } = await folderFixture(t)
  const names = Array.from({ length: 21 }, (_, index) => `r${String(index).padStart(2, '0')}`)

  for (const name of names) await makeRepo(parent, name)
  const repositories = await store.projectRepositories(project.id)

  assert.equal(repositories.length, 20)
  assert.deepEqual(
    repositories.map((entry) => entry.name),
    names.slice(0, 20),
  )
})

test('createSetInFolder creates child grants and reuses them on later sets', async (t) => {
  const { directory, parent, store, project } = await folderFixture(t)

  await makeRepo(parent, 'alpha')
  await makeRepo(parent, 'beta')
  const set = await store.createSetInFolder(
    {
      projectId: project.id,
      repos: ['beta', 'alpha'],
      sessionId: randomUUID(),
      runtimeId: 'local-runtime',
      branchSlug: 'task',
    },
    guard,
  )
  const grants = store.registry.read().projects

  assert.equal(grants.length, 3)
  for (const name of ['alpha', 'beta']) {
    const grant = grants.find((entry) => entry.path === path.join(parent, name))

    assert.ok(grant)
    assert.equal(grant.parentId, project.id)
    const member = set.members.find((entry) => entry.projectId === grant.id)

    assert.ok(member)
    assert.equal(member.worktreeRoot, path.join(directory, 'sets', set.id, name))
  }
  const second = await store.createSetInFolder(
    {
      projectId: project.id,
      repos: ['alpha', 'beta'],
      sessionId: randomUUID(),
      runtimeId: 'local-runtime',
      branchSlug: 'task',
    },
    guard,
  )

  assert.equal(store.registry.read().projects.length, 3)
  assert.deepEqual(
    second.members.map((member) => member.projectId).sort(),
    set.members.map((member) => member.projectId).sort(),
  )
})

test('createSetInFolder rejects names that are not listed without touching storage', async (t) => {
  const { directory, parent, store, project } = await folderFixture(t)

  await makeRepo(parent, 'alpha')
  await makeRepo(parent, 'beta')
  for (const repos of [
    ['alpha', '..'],
    ['a/b', 'alpha'],
    ['Alpha', 'alpha'],
    ['alpha', 'missing'],
    ['alpha'],
  ])
    await assert.rejects(
      store.createSetInFolder(
        {
          projectId: project.id,
          repos,
          sessionId: randomUUID(),
          runtimeId: 'local-runtime',
          branchSlug: 'task',
        },
        guard,
      ),
    )
  assert.equal(store.registry.read().projects.length, 1)
  assert.equal(store.listSets().length, 0)
  await assert.rejects(access(path.join(directory, 'sets')))
  assert.equal(git(path.join(parent, 'alpha'), 'branch', '--list', 'mep/*'), '')
})

test('revoking a parent grant revokes children and blocks their sets and turns', async (t) => {
  const { parent, store, project } = await folderFixture(t)

  await makeRepo(parent, 'alpha')
  await makeRepo(parent, 'beta')
  const set = await store.createSetInFolder(
    {
      projectId: project.id,
      repos: ['alpha', 'beta'],
      sessionId: randomUUID(),
      runtimeId: 'local-runtime',
      branchSlug: 'task',
    },
    guard,
  )

  store.revokeProject(project.id)
  const children = store.registry.read().projects.filter((entry) => entry.parentId === project.id)

  assert.equal(children.length, 2)
  assert.equal(
    children.every((entry) => entry.revoked),
    true,
  )
  for (const member of set.members) await assert.rejects(store.project(member.projectId), /expired/)
  const status = await store.setStatus(set.id)

  assert.equal(
    status.members.every((member) => member.status.missing),
    true,
  )
  await assert.rejects(
    store.setAction(
      set.id,
      'complete',
      () => Promise.resolve(true),
      guard,
      (_, __, run) => run(),
    ),
    /missing its checkout/,
  )
  await assert.rejects(
    validateSetTurn(store, set, set.root, 'local-runtime', new Set()),
    /unavailable/,
  )
})

test('a child grant refuses a missing parent or a parent whose identity changed', async (t) => {
  const { parent, store, project } = await folderFixture(t)

  await makeRepo(parent, 'alpha')
  await makeRepo(parent, 'beta')
  const set = await store.createSetInFolder(
    {
      projectId: project.id,
      repos: ['alpha', 'beta'],
      sessionId: randomUUID(),
      runtimeId: 'local-runtime',
      branchSlug: 'task',
    },
    guard,
  )
  const child = set.members[0].projectId

  store.registry.update((data) => {
    const grant = data.projects.find((entry) => entry.id === project.id)

    assert.ok(grant)
    grant.identity = '0'.repeat(64)
  })
  await assert.rejects(store.project(child), /expired/)
  store.registry.update((data) => {
    data.projects = data.projects.filter((entry) => entry.id !== project.id)
  })
  await assert.rejects(store.project(child), /expired/)
})

test('an old registry without parentId still loads and keeps validating', async (t) => {
  const { directory, projects } = await fixture(t)
  const registry = JSON.parse(await readFile(path.join(directory, 'registry.json'), 'utf8')) as {
    projects: { parentId?: string; identity: string }[]
  }

  assert.equal(validRegistry(registry), true)
  assert.equal(
    registry.projects.every((entry) => entry.parentId === undefined),
    true,
  )
  const reopened = new Worktrees(directory)

  assert.equal((await reopened.project(projects[0].id)).id, projects[0].id)
  registry.projects[0].identity = 'not-a-hash'
  assert.equal(validRegistry(registry), false)
  registry.projects[0].identity = 'a'.repeat(64)
  Object.assign(registry.projects[0], { parentId: 'not-a-uuid' })
  assert.equal(validRegistry(registry), false)
  Object.assign(registry.projects[0], { parentId: projects[1].id })
  assert.equal(validRegistry(registry), true)
  await writeFile(path.join(directory, 'registry.json'), JSON.stringify(registry))
  assert.equal(new Worktrees(directory).registry.read().projects[0].parentId, projects[1].id)
})

test('only a top-level folder creates child grants and picking a child folder makes it top-level', async (t) => {
  const { parent, store, project } = await folderFixture(t)
  const alpha = await makeRepo(parent, 'alpha')

  await makeRepo(parent, 'beta')
  await makeRepo(alpha, 'inner')
  await makeRepo(alpha, 'other')
  const set = await store.createSetInFolder(
    {
      projectId: project.id,
      repos: ['alpha', 'beta'],
      sessionId: randomUUID(),
      runtimeId: 'local-runtime',
      branchSlug: 'task',
    },
    guard,
  )
  const child = set.members.find((member) => member.sourceRoot === alpha)

  assert.ok(child)
  await assert.rejects(
    store.createSetInFolder(
      {
        projectId: child.projectId,
        repos: ['inner', 'other'],
        sessionId: randomUUID(),
        runtimeId: 'local-runtime',
        branchSlug: 'task',
      },
      guard,
    ),
    /source project folder/,
  )
  store.revokeProject(project.id)
  const picked = await store.authorize(alpha, guard)
  const grant = store.registry.read().projects.find((entry) => entry.id === picked.id)

  assert.equal(grant?.parentId, undefined)
  assert.equal((await store.project(picked.id)).id, picked.id)
})
