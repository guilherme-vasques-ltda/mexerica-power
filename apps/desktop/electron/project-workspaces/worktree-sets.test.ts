// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { mkdir, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { test } from 'node:test'

import { expectedRoot, setMemberName, setMemberPath, setRootPath } from './paths.ts'
import { validRegistry } from './registry.ts'
import { assertUnboundRequest, validateSetTurn } from './set-turn.ts'
import { JsonStore, object } from './store.ts'
import { fixture, git, guard, makeRepo } from './worktree-set-fixture.ts'
import { Worktrees } from './worktrees.ts'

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
  const { directory, store, roots, projects, createSet } = await fixture(t)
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
      assert.equal(member.setId, set.id)
      assert.equal(
        member.worktreeRoot,
        path.join(directory, 'sets', set.id, path.basename(roots[index])),
      )
    }
    assert.equal(set.root, path.join(directory, 'sets', set.id))
    assert.deepEqual(
      (await readdir(set.root)).sort(),
      projectList.map((_, index) => path.basename(roots[index])).sort(),
    )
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
  assert.deepEqual(await readdir(path.join(store.directory, 'sets')), [])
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

test('sanitizes and de-duplicates member folder names inside the set root', async (t) => {
  const { temp, directory, store, createSet } = await fixture(t)

  await mkdir(path.join(temp, 'a'), { recursive: true })
  await mkdir(path.join(temp, 'b'), { recursive: true })
  const sharedA = await makeRepo(path.join(temp, 'a'), 'Same Repo!')
  const sharedB = await makeRepo(path.join(temp, 'b'), 'Same Repo!')
  const projectA = await store.authorize(sharedA, guard)
  const projectB = await store.authorize(sharedB, guard)
  const set = await createSet([projectA.id, projectB.id])

  assert.deepEqual(
    set.members.map((member) => path.basename(member.worktreeRoot)),
    ['same-repo', 'same-repo-2'],
  )
  assert.equal(set.root, path.join(directory, 'sets', set.id))
  assert.deepEqual((await readdir(set.root)).sort(), ['same-repo', 'same-repo-2'])
  assert.equal(expectedRoot(directory, set.members[0]), set.members[0].worktreeRoot)
})

test('checks set members and refuses tampered member folders or set roots', async (t) => {
  const { temp, store, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])
  const member = set.members[0]

  assert.equal((await store.checked(store.get(member.id))).git.branch, set.branch)
  assert.equal((await store.status(member.id)).missing, false)

  store.patch(member.id, { worktreeRoot: `${set.root}${path.sep}..` })
  await assert.rejects(store.checked(store.get(member.id)), /Invalid workspace set/)
  store.patch(member.id, { worktreeRoot: path.join(member.worktreeRoot, 'nested', 'repo') })
  await assert.rejects(store.checked(store.get(member.id)), /Worktree is closed/)
  store.patch(member.id, { worktreeRoot: member.worktreeRoot })
  assert.equal((await store.checked(store.get(member.id))).git.branch, set.branch)

  const outside = path.join(temp, 'outside')

  await mkdir(outside)
  await rm(member.worktreeRoot, { recursive: true, force: true })

  if (process.platform !== 'win32') {
    await symlink(outside, member.worktreeRoot)
    await assert.rejects(store.checked(store.get(member.id)))
    assert.equal((await store.status(member.id)).missing, true)
    await rm(member.worktreeRoot)
    await rename(set.root, path.join(temp, 'moved-set'))

    await symlink(path.join(temp, 'moved-set'), set.root)
    const other = set.members[1]

    await assert.rejects(store.checked(store.get(other.id)))
    assert.throws(
      () => expectedRoot(store.directory, { ...member, worktreeRoot: `${set.root}${path.sep}..` }),
      /Invalid workspace set/,
    )
    assert.throws(() => setMemberPath(store.directory, set.id, 'a/b'), /Invalid workspace set/)
    assert.throws(() => setMemberPath(store.directory, set.id, '..'), /Invalid workspace set/)
    assert.throws(() => setRootPath(store.directory, 'not-a-uuid'), /Invalid record ID/)
  }
})

test('validateSetTurn accepts only the open set root with intact members', async (t) => {
  const { directory, store, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])
  const other = await createSet([projects[0].id, projects[2].id])
  const check = (
    candidate: typeof set,
    requested?: string,
    runtimeId?: string,
    guarded?: Set<string>,
  ) => validateSetTurn(store, candidate, requested, runtimeId, guarded ?? new Set())

  await check(set, set.root, 'local-runtime')
  await check(set, undefined, undefined)
  for (const requested of [
    set.members[0].workspacePath,
    set.members[0].worktreeRoot,
    path.join(directory, 'sets'),
    other.root,
  ])
    await assert.rejects(check(set, requested), /Conversation worktree is unavailable/)
  await assert.rejects(
    check(set, set.root, 'other-runtime'),
    /Conversation worktree is unavailable/,
  )
  await assert.rejects(
    check(set, set.root, 'local-runtime', new Set([set.members[1].worktreeRoot])),
    /Conversation worktree is unavailable/,
  )

  store.patch(set.members[0].id, { state: 'missing' })
  const broken = store.setBinding(set.sessionId!)!

  await assert.rejects(
    check(broken, set.root, 'local-runtime'),
    /Conversation worktree is unavailable/,
  )
  store.patch(set.members[0].id, { state: 'ready' })
  store.registry.update((data) => {
    const stored = data.sets!.find((entry) => entry.id === set.id)

    stored!.closedAt = Date.now()
  })
  await assert.rejects(
    check(set, set.root, 'local-runtime'),
    /Conversation worktree is unavailable/,
  )
})

test('an unbound session cannot request any path inside the sets folder', async (t) => {
  const { directory, store, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])

  for (const requested of [
    path.join(directory, 'sets'),
    set.root,
    set.members[0].worktreeRoot,
    set.members[0].workspacePath,
  ])
    await assert.rejects(assertUnboundRequest(store.directory, requested), /Unbound worktree/)
  await assertUnboundRequest(store.directory, undefined)
  await assertUnboundRequest(store.directory, path.join(directory, '..', '..', 'elsewhere'))
})

test('attach refuses a member of an open set', async (t) => {
  const { store, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])
  const member = set.members[0]

  store.patch(member.id, { sessionId: null })
  await assert.rejects(
    store.attach(
      {
        id: member.id,
        projectId: member.projectId,
        sessionId: randomUUID(),
        runtimeId: 'local-runtime',
      },
      guard,
    ),
    /unavailable for attachment/,
  )
})

test('set names are sanitized, fall back safely and fit the pattern', () => {
  const used = new Set<string>()

  assert.equal(setMemberName('My Repo!', used), 'my-repo')
  assert.equal(setMemberName('.', used), 'repo')
  assert.equal(setMemberName('..', used), 'repo-2')
  assert.equal(setMemberName('Repo', used), 'repo-3')
  assert.equal(setMemberName('é', new Set()), 'repo')
  const long = setMemberName('a'.repeat(80), new Set())

  assert.equal(long.length, 64)
  assert.throws(
    () => setMemberPath(path.join(path.sep, 'capy-nonexistent', 'scope'), randomUUID(), '.'),
    /Invalid workspace set/,
  )
})

test('registry validation requires an absolute set root and a uuid member setId', async (t) => {
  const { directory, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])
  const registry = JSON.parse(await readFile(path.join(directory, 'registry.json'), 'utf8')) as {
    sets: { root: string }[]
    worktrees: { setId?: string }[]
  }

  assert.equal(validRegistry(registry), true)
  registry.sets[0].root = 'relative/path'
  assert.equal(validRegistry(registry), false)
  registry.sets[0].root = set.root
  registry.worktrees[0].setId = 'not-a-uuid'
  assert.equal(validRegistry(registry), false)
  registry.worktrees[0].setId = set.id
  assert.equal(validRegistry(registry), true)
})

test('a set saved without a root folder keeps the registry valid but cannot run turns', async (t) => {
  const { directory, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])
  const file = path.join(directory, 'registry.json')
  const registry = JSON.parse(await readFile(file, 'utf8')) as { sets: { root?: string }[] }

  delete registry.sets[0].root
  assert.equal(validRegistry(registry), true)
  await writeFile(file, JSON.stringify(registry))
  const reopened = new Worktrees(directory)
  const legacy = reopened.getSet(set.id)

  assert.equal(legacy.root, '')
  await assert.rejects(
    validateSetTurn(reopened, legacy, undefined, undefined, new Set()),
    /unavailable/,
  )
})

test('turns refuse a set whose members belong to another set or conversation', async (t) => {
  const { store, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])
  const foreign = {
    ...set,
    members: [{ ...set.members[0], setId: randomUUID() }, set.members[1]],
  }
  const otherSession = {
    ...set,
    members: [set.members[0], { ...set.members[1], sessionId: randomUUID() }],
  }

  for (const candidate of [foreign, otherSession])
    await assert.rejects(
      validateSetTurn(store, candidate, set.root, undefined, new Set()),
      /unavailable/,
    )
})

test('a member of an open set cannot be released on its own', async (t) => {
  const { store, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])
  const member = set.members[0]

  await assert.rejects(
    store.release(member.id, String(member.sessionId), guard),
    /cannot be detached individually/,
  )
  assert.equal(store.get(member.id).sessionId, member.sessionId)
})
