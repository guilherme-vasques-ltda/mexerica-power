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
    handle?: (channel: string, input: unknown) => unknown
    botRequirements?: boolean
    botPackageRequest?: (method: string, path: string) => Promise<unknown>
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
      if (options.handle) return Promise.resolve(options.handle(channel, input))

      return Promise.resolve(
        options.reply ?? (channel === 'project-workspaces:create-set' ? set : record),
      )
    },
    options.botRequirements
      ? {
          mexericaBotPackagesRequest:
            options.botPackageRequest ??
            (async (_method, path) => {
              if (path.endsWith('/installed'))
                return { ok: true, body: { bots: [{ botId: 'bot', packageId: 'package' }] } }

              return {
                ok: true,
                body: {
                  packageId: 'package',
                  revision: 3,
                  requirements: [
                    { provider: 'gmail', required: true, reason: 'Read mail', state: 'ready' },
                  ],
                },
              }
            }),
        }
      : {},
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

test('two requests get separate sessions and copies from a single base', async () => {
  const { result, calls } = await prepare(
    { mode: 'worktree', branchSlug: 'page', alternative: '  Simplify  ' },
    {
      current: [true, true, true],
      handle: (_channel, input) => {
        const { sessionId, branchSlug } = input as { sessionId: string; branchSlug: string }

        return { ...record, id: branchSlug, sessionId, workspacePath: `/copies/${branchSlug}` }
      },
    },
  )

  assert.equal(calls.length, 2)
  assert.equal(result?.workspacePath, '/copies/page-a')
  assert.equal(result?.alternative?.workspacePath, '/copies/page-b')
  assert.notEqual(result?.sessionId, result?.alternative?.sessionId)
  assert.equal(result?.alternative?.prompt, 'Simplify')
})

test('a base change releases both copies without launching or deleting them', async () => {
  const released: string[] = []

  await assert.rejects(
    prepare(
      { mode: 'worktree', branchSlug: 'page', alternative: 'Second' },
      {
        current: [true, true, true],
        handle: (channel, input) => {
          const { sessionId, branchSlug, id } = input as {
            sessionId: string
            branchSlug: string
            id: string
          }

          if (channel === 'project-workspaces:release') {
            released.push(id)

            return true
          }

          return {
            ...record,
            id: branchSlug,
            sessionId,
            baseCommit: branchSlug,
            workspacePath: `/copies/${branchSlug}`,
          }
        },
      },
    ),
    /original changed/,
  )
  assert.deepEqual(released, ['page-a', 'page-b'])
})

test('the chosen one-shot preparation must succeed in the assigned folder before dispatch', async () => {
  for (const succeeds of [true, false]) {
    let ran = false
    let released = false
    const action = prepare(
      { mode: 'worktree', branchSlug: 'ready', prepare: { id: 'check', updatedAt: 5 } },
      {
        current: [true, true, true, true, true, true],
        handle: (channel, input) => {
          if (channel === 'project-workspaces:create') return record
          if (channel === 'project-workspaces:release') {
            released = true

            return true
          }
          if (channel === 'project-commands:start') {
            assert.deepEqual(input, {
              projectId: 'project',
              workspaceId: record.id,
              id: 'check',
              expectedUpdatedAt: 5,
            })
            ran = true

            return true
          }

          return {
            cwd: record.workspacePath,
            commands: [
              {
                id: 'check',
                updatedAt: 5,
                run: ran
                  ? { state: succeeds ? 'exited' : 'failed', code: succeeds ? 0 : 1 }
                  : { state: 'stopped' },
              },
            ],
          }
        },
      },
    )

    if (succeeds) assert.equal((await action).result, record)
    else await assert.rejects(action, /did not finish/)
    assert.equal(released, !succeeds)
  }
})

test('cancelling a preparation stops the command before releasing either copy', async () => {
  const calls: string[] = []

  await assert.rejects(
    prepare(
      {
        mode: 'worktree',
        branchSlug: 'pair',
        alternative: 'Try B',
        prepare: { id: 'build', updatedAt: 1 },
      },
      {
        current: [true, true, true, false],
        handle: (channel, input) => {
          const { branchSlug, sessionId } = input as { branchSlug: string; sessionId: string }

          calls.push(channel)
          if (channel === 'project-workspaces:create')
            return { ...record, id: branchSlug, sessionId, workspacePath: `/copies/${branchSlug}` }
          if (channel === 'project-commands:list')
            return {
              cwd: '/copies/pair-a',
              commands: [{ id: 'build', updatedAt: 1, run: { state: 'stopped' } }],
            }
          if (channel === 'project-commands:stop')
            assert.deepEqual(input, { projectId: 'project', workspaceId: 'pair-a', id: 'build' })

          return true
        },
      },
    ),
    /did not finish/,
  )
  assert.deepEqual(calls.slice(3), [
    'project-commands:start',
    'project-commands:stop',
    'project-workspaces:release',
    'project-workspaces:release',
  ])
})

test('a paired copy is not dispatched when its Bot package connection changes while preparing', async () => {
  let teamReads = 0
  const started: string[] = []
  const released: string[] = []
  const action = prepare(
    {
      mode: 'worktree',
      branchSlug: 'pair',
      alternative: 'Try B',
      prepare: { id: 'build', updatedAt: 1 },
      packageSource: { botId: 'bot', packageId: 'package', revision: 3 },
    },
    {
      current: Array.from({ length: 30 }, () => true),
      botRequirements: true,
      botPackageRequest: async (_method, path) => {
        if (path.endsWith('/installed')) {
          teamReads++

          return {
            ok: true,
            body: {
              bots: teamReads >= 7 ? [] : [{ botId: 'bot', packageId: 'package' }],
            },
          }
        }

        return {
          ok: true,
          body: {
            packageId: 'package',
            revision: 3,
            requirements: [
              { provider: 'gmail', required: true, reason: 'Read mail', state: 'ready' },
            ],
          },
        }
      },
      handle: (channel, input) => {
        if (channel === 'project-workspaces:create') {
          const { branchSlug, sessionId } = input as { branchSlug: string; sessionId: string }

          return { ...record, id: branchSlug, sessionId, workspacePath: `/copies/${branchSlug}` }
        }
        if (channel === 'project-commands:start') {
          started.push((input as { workspaceId: string }).workspaceId)

          return true
        }
        if (channel === 'project-commands:list')
          return {
            cwd: `/copies/${(input as { workspaceId: string }).workspaceId}`,
            commands: [
              {
                id: 'build',
                updatedAt: 1,
                run: started.includes((input as { workspaceId: string }).workspaceId)
                  ? { state: 'exited', code: 0 }
                  : { state: 'stopped' },
              },
            ],
          }
        if (channel === 'project-workspaces:release') {
          released.push((input as { id: string }).id)

          return true
        }

        return true
      },
    },
  )

  await assert.rejects(action, /Bot package changed/)
  assert.equal(started.length, 1)
  assert.deepEqual(released, ['pair-a', 'pair-b'])
})

test('required package access blocks both copies before any project command can run', async () => {
  const calls: string[] = []
  const result = prepare(
    {
      mode: 'worktree',
      branchSlug: 'pair',
      alternative: 'Try B',
      packageSource: { botId: 'bot', packageId: 'package', revision: 3 },
    },
    {
      current: Array.from({ length: 10 }, () => true),
      botRequirements: true,
      handle: (channel) => {
        calls.push(channel)

        return record
      },
      botPackageRequest: async (_method, path) =>
        path.endsWith('/installed')
          ? { ok: true, body: { bots: [{ botId: 'bot', packageId: 'package' }] } }
          : {
              ok: true,
              body: {
                packageId: 'package',
                revision: 3,
                requirements: [
                  { provider: 'gmail', required: true, reason: 'Read mail', state: 'missing' },
                ],
              },
            },
    },
  )

  await assert.rejects(result, /not ready/)
  assert.deepEqual(calls, [])
})

test('a selected package does not auto-run any of its commands', async () => {
  const { calls } = await prepare(
    {
      mode: 'worktree',
      branchSlug: 'verified',
      packageSource: { botId: 'bot', packageId: 'package', revision: 3 },
    },
    { botRequirements: true, current: Array.from({ length: 12 }, () => true) },
  )

  assert.equal(
    calls.some(([channel]) => channel === 'project-commands:start'),
    false,
  )
})
