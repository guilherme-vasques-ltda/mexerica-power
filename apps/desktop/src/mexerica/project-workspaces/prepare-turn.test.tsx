import assert from 'node:assert/strict'

import { test } from 'bun:test'

import { record, renderUi } from './ui-test-fixtures.tsx'

import type { WorkspaceSelection } from './contract.ts'

const project = { id: 'project', projectKey: 'key', path: '/projects', baseBranch: 'main' }
const reservation = { sessionId: 'session', projectId: 'project', runtimeId: 'runtime' }
const set = {
  id: 'set',
  root: '/copies/set',
  sessionId: 'session',
  runtimeId: 'runtime',
  members: ['api', 'site'].map((id) => ({ ...record, id, setId: 'set' })),
}

async function prepare(
  selection: WorkspaceSelection,
  options: {
    current?: boolean[]
    baseBranch?: string | null
    multi?: boolean
    reply?: unknown
  } = {},
) {
  const calls: [string, unknown][] = []
  const checks = [...(options.current ?? [true, true])]
  const result = await renderUi(
    <div />,
    async () => {
      const { prepareWorkspace } = await import('./prepare-turn.ts')
      const { setMultiRepoEnabled } = await import('./multi-repo-preference.ts')

      setMultiRepoEnabled(options.multi ?? true)

      return prepareWorkspace(
        'team',
        { ...project, baseBranch: options.baseBranch === undefined ? 'main' : options.baseBranch },
        selection,
        reservation,
        () => checks.shift() ?? false,
      )
    },
    (channel, _team, input) => {
      calls.push([channel, input])

      return Promise.resolve(
        options.reply ?? (channel === 'project-workspaces:create-set' ? set : record),
      )
    },
  )

  return { result, calls }
}

test('two or more checked repositories create one copy and start in its folder', async () => {
  const { result, calls } = await prepare({
    mode: 'worktree',
    branchSlug: 'fix',
    repos: ['api', 'site'],
  })

  assert.deepEqual(result, { sessionId: 'session', workspacePath: '/copies/set' })
  assert.deepEqual(calls, [
    [
      'project-workspaces:create-set',
      { ...reservation, repos: ['api', 'site'], branchSlug: 'fix' },
    ],
  ])
})

test('a stale intent creates no set', async () => {
  const { result, calls } = await prepare(
    { mode: 'worktree', branchSlug: 'fix', repos: ['api', 'site'] },
    { current: [false] },
  )

  assert.equal(result, null)
  assert.deepEqual(calls, [])
})

test('a set whose intent went stale during creation is kept and the turn does not start', async () => {
  const { result, calls } = await prepare(
    { mode: 'worktree', branchSlug: 'fix', repos: ['api', 'site'] },
    { current: [true, false] },
  )

  assert.equal(result, null)
  assert.deepEqual(
    calls.map(([channel]) => channel),
    ['project-workspaces:create-set'],
  )
})

test('one checked repository, or the option off, keeps the single copy flow', async () => {
  const single = await prepare({ mode: 'worktree', branchSlug: 'fix', repos: ['api'] })
  const off = await prepare(
    { mode: 'worktree', branchSlug: 'fix', repos: ['api', 'site'] },
    { multi: false },
  )

  for (const { result, calls } of [single, off]) {
    assert.equal(result, record)
    assert.deepEqual(calls, [['project-workspaces:create', { ...reservation, branchSlug: 'fix' }]])
  }
})

test('a folder that is not a repository with fewer than two checked does nothing', async () => {
  const { result, calls } = await prepare(
    { mode: 'worktree', branchSlug: 'fix', repos: ['api'] },
    { baseBranch: null },
  )

  assert.equal(result, null)
  assert.deepEqual(calls, [])
})

test('a stale single copy is released as before', async () => {
  const { result, calls } = await prepare(
    { mode: 'existing', worktreeId: record.id },
    { current: [true, false] },
  )

  assert.equal(result, null)
  assert.deepEqual(calls, [
    ['project-workspaces:attach', { ...reservation, id: record.id }],
    ['project-workspaces:release', { id: record.id, sessionId: 'session' }],
  ])
})

test('a cancelled request does not reserve a single copy', async () => {
  const { result, calls } = await prepare(
    { mode: 'worktree', branchSlug: 'fix' },
    { current: [false] },
  )

  assert.equal(result, null)
  assert.deepEqual(calls, [])
})

test('a mismatched or incomplete workspace cannot start the first turn', async () => {
  for (const reply of [
    { ...record, state: 'creating' },
    { ...record, sessionId: 'other' },
    { ...record, runtimeId: 'other' },
    { ...record, projectKey: 'other' },
    { ...record, id: 'other' },
  ])
    await assert.rejects(
      prepare({ mode: 'existing', worktreeId: record.id }, { reply }),
      /Unexpected workspace binding/,
    )
  for (const members of [
    [],
    [set.members[0], set.members[0]],
    [set.members[0], { ...set.members[1], state: 'missing' }],
  ])
    await assert.rejects(
      prepare(
        { mode: 'worktree', branchSlug: 'fix', repos: ['api', 'site'] },
        { reply: { ...set, members } },
      ),
      /Incomplete workspace set/,
    )
})
