// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { before, beforeEach, test, mock } from 'node:test'
import { promisify } from 'node:util'

import { fixture, guard } from './worktree-set-fixture.ts'
import { SetActionStopped } from './worktree-set-actions.ts'

import type { SignedIn } from '../account-request.ts'

const execFileAsync = promisify(execFile)

type Maintain = typeof import('./service.ts').maintainWorktree

let maintainWorktree: Maintain
let beginWorkspaceTurn: typeof import('./turns.ts').beginWorkspaceTurn
let detail: Record<string, unknown> | null
let queued: unknown[]
let terminals: unknown[]
let runs: { workspace: string }[] = []
const stopped: string[] = []
const account = {
  api: 'https://example.invalid',
  userId: 'user',
  signal: new AbortController().signal,
} as unknown as SignedIn

before(async () => {
  mock.module('electron', { namedExports: { app: { getPath: () => '/tmp' } } })
  mock.module('../agent/http.ts', {
    namedExports: {
      callJson: (_method: string, url: string) =>
        url.includes('/queue')
          ? Promise.resolve({ messages: queued })
          : detail
            ? Promise.resolve(detail)
            : Promise.reject(Object.assign(new Error('missing'), { status: 404 })),
    },
  })
  mock.module('../local-terminal.ts', {
    namedExports: {
      localTerminals: {
        inDirectories: () => terminals,
        closeDirectories: () => {
          stopped.push('terminals')

          return Promise.resolve()
        },
      },
    },
  })
  mock.module('./command-processes.ts', {
    namedExports: {
      processes: {
        active: (match: (run: { workspace: string }) => boolean) => runs.filter(match),
        stopMatching: (match: (run: { workspace: string }) => boolean) => {
          if (runs.some(match)) stopped.push('processes')

          return Promise.resolve()
        },
      },
    },
  })
  mock.module('../main/device-identity.ts', { namedExports: { readDeviceIdentity: () => ({}) } })
  mock.module('../mexerica/project-clone/clone.ts', {
    namedExports: { waitForClones: () => Promise.resolve() },
  })
  ;({ maintainWorktree } = await import('./service.ts'))
  ;({ beginWorkspaceTurn } = await import('./turns.ts'))
})

beforeEach(() => {
  detail = null
  queued = []
  runs = []
  terminals = []
  stopped.length = 0
})

async function pair(t: Parameters<typeof fixture>[0]) {
  const { store, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])
  const sessionId = set.sessionId as string
  const discard = (ask: (commands: number, terminals: number) => Promise<boolean>) =>
    store.setAction(
      set.id,
      'discard',
      () => Promise.resolve(true),
      guard,
      (rec, destination, operation) =>
        maintainWorktree(account, 'team', rec, destination, ask, operation),
    )
  const intact = () =>
    set.members.every(
      (member) => store.get(member.id).state === 'ready' && existsSync(member.worktreeRoot),
    )

  return { store, set, sessionId, discard, intact }
}

test('a process in the second member is asked about before anything is removed; cancelling keeps every member', async (t) => {
  const { set, discard, intact } = await pair(t)
  const order: string[] = []

  detail = { isOwner: true, activeRun: null, runtimeState: { state: 'idle' } }
  runs = [{ workspace: set.members[1].worktreeRoot }]
  await assert.rejects(
    discard((commands) => {
      order.push(`ask:${String(commands)}:${String(intact())}`)

      return Promise.resolve(false)
    }),
    /cancelled/,
  )
  assert.deepEqual(order, ['ask:1:true'])
  assert.equal(intact(), true)
  assert.equal(stopped.includes('processes'), false)
  assert.equal(await discard(() => Promise.resolve(true)), true)
  for (const member of set.members) assert.equal(existsSync(member.worktreeRoot), false)
})

test('an active turn on the set blocks the discard and nothing is removed', async (t) => {
  const { set, sessionId, discard, intact } = await pair(t)
  const end = await beginWorkspaceTurn({ account, teamId: 'team', sessionId })

  t.after(end)
  await assert.rejects(
    discard(() => Promise.resolve(true)),
    /turn to finish/,
  )
  assert.equal(intact(), true)
  assert.equal(set.members.length, 2)
})

test('a queued message blocks the whole set before any removal', async (t) => {
  const { discard, intact } = await pair(t)

  detail = { isOwner: true, activeRun: null, runtimeState: { state: 'idle' } }
  queued = [{}]
  await assert.rejects(
    discard(() => Promise.resolve(true)),
    /queued/,
  )
  assert.equal(intact(), true)
})

test('a member that changed after confirmation stops the set before the first removal', async (t) => {
  const { set, discard, intact } = await pair(t)

  detail = { isOwner: true, activeRun: null, runtimeState: { state: 'idle' } }
  runs = [{ workspace: set.members[1].worktreeRoot }]
  await assert.rejects(
    discard(() => {
      writeFileSync(path.join(set.members[1].workspacePath, 'late.txt'), 'late')

      return Promise.resolve(true)
    }),
    /stopped at project/,
  )
  assert.equal(intact(), true)
})

test('a member that cannot be removed stops the set before any removal and reports nothing was removed', async (t) => {
  const { store, set, discard, intact } = await pair(t)

  detail = { isOwner: true, activeRun: null, runtimeState: { state: 'idle' } }
  await execFileAsync('git', ['checkout', '-q', '-b', 'elsewhere'], {
    cwd: set.members[1].workspacePath,
  })
  await assert.rejects(
    discard(() => Promise.resolve(true)),
    (error: unknown) => {
      assert.ok(error instanceof SetActionStopped)
      assert.deepEqual(error.names, [])

      return true
    },
  )
  assert.equal(intact(), true)
  assert.equal(store.get(set.members[0].id).state, 'ready')
})

test('a failure after the first removal says which folders were already removed', async (t) => {
  const { store, set } = await pair(t)

  detail = { isOwner: true, activeRun: null, runtimeState: { state: 'idle' } }
  const failing = () => {
    if (!existsSync(set.members[0].worktreeRoot)) throw new Error('stopped')
    guard()
  }

  await assert.rejects(
    store.setAction(
      set.id,
      'discard',
      () => Promise.resolve(true),
      failing,
      (rec, destination, operation) =>
        maintainWorktree(account, 'team', rec, destination, () => Promise.resolve(true), operation),
    ),
    (error: unknown) => {
      assert.ok(error instanceof SetActionStopped)
      assert.deepEqual(error.names, [path.basename(set.members[0].sourceRoot)])

      return true
    },
  )
  assert.equal(existsSync(set.members[0].worktreeRoot), false)
  assert.equal(existsSync(set.members[1].worktreeRoot), true)
})
