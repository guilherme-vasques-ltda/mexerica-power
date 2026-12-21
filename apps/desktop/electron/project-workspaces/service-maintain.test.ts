// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { before, beforeEach, test, mock } from 'node:test'

import { fixture, guard } from './worktree-set-fixture.ts'
import { worktreeAction } from './worktree-actions.ts'

import type { SignedIn } from '../account-request.ts'
import type { WorktreeRecord } from '../../src/mexerica/project-workspaces/contract.ts'

type Maintain = typeof import('./service.ts').maintainWorktree

let maintainWorktree: Maintain
let beginWorkspaceTurn: typeof import('./turns.ts').beginWorkspaceTurn
let detail: Record<string, unknown> | null
let queued: unknown[]
let running: unknown[]
let terminals: unknown[]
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
        active: () => running,
        stopMatching: () => {
          stopped.push('processes')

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
  running = []
  terminals = []
  stopped.length = 0
})

async function single(t: Parameters<typeof fixture>[0]) {
  const { store, projects } = await fixture(t)
  const sessionId = crypto.randomUUID()
  const record = (await store.create(
    { projectId: projects[0].id, sessionId, runtimeId: 'local-runtime', branchSlug: 'task' },
    guard,
  )) as WorktreeRecord
  const discard = (
    confirmProcesses: (commands: number, terminals: number) => Promise<boolean> = () =>
      Promise.resolve(true),
  ) =>
    worktreeAction(
      store,
      record.id,
      'discard',
      () => Promise.resolve(true),
      guard,
      (rec, destination, operation) =>
        maintainWorktree(account, 'team', rec, destination, confirmProcesses, operation),
    )

  return { store, record, sessionId, discard }
}

test('discard through maintenance removes the copy when nothing is using it', async (t) => {
  const { store, record, discard } = await single(t)

  detail = { isOwner: true, activeRun: null, runtimeState: { state: 'idle' } }
  assert.equal(await discard(), true)
  assert.equal(store.get(record.id).state, 'closed')
  assert.equal(existsSync(record.worktreeRoot), false)
})

test('an active turn blocks the discard and keeps every file', async (t) => {
  const { store, record, sessionId, discard } = await single(t)
  const end = await beginWorkspaceTurn({ account, teamId: 'team', sessionId })

  t.after(end)
  await assert.rejects(discard(), /turn to finish/)
  assert.equal(store.get(record.id).state, 'ready')
  assert.equal(existsSync(record.worktreeRoot), true)
})

test('a running conversation or queued messages block the discard', async (t) => {
  const { store, record, discard } = await single(t)

  detail = { isOwner: true, activeRun: { streamId: 'x' } }
  await assert.rejects(discard(), /active turn/)
  detail = { isOwner: true, activeRun: null, runtimeState: { state: 'idle' } }
  queued = [{}]
  await assert.rejects(discard(), /queued/)
  assert.equal(store.get(record.id).state, 'ready')
  assert.equal(existsSync(record.worktreeRoot), true)
})

test('processes and terminals ask first; refusing keeps everything and nothing is stopped', async (t) => {
  const { store, record, discard } = await single(t)
  const asked: number[] = []
  const ask = (commands: number, terminal: number) => {
    asked.push(commands, terminal)

    return Promise.resolve(true)
  }

  detail = { isOwner: true, activeRun: null, runtimeState: { state: 'idle' } }
  running = [{}]
  terminals = [{}, {}]
  await assert.rejects(
    discard((commands, terminal) => {
      asked.push(commands, terminal)

      return Promise.resolve(false)
    }),
    /cancelled/,
  )
  assert.deepEqual(stopped, [])
  assert.equal(store.get(record.id).state, 'ready')
  assert.equal(existsSync(record.worktreeRoot), true)
  assert.deepEqual(asked, [1, 2])
  assert.equal(await discard(ask), true)
  assert.deepEqual(stopped.sort(), ['processes', 'terminals'])
  assert.deepEqual(asked, [1, 2, 1, 2])
})
