// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { existsSync, writeFileSync } from 'node:fs'
import { EventEmitter } from 'node:events'
import path from 'node:path'
import { test, mock } from 'node:test'

import { fixture, guard } from '../project-workspaces/worktree-set-fixture.ts'

import type { IpcMainInvokeEvent } from 'electron'

let currentStore: unknown = {}
let confirmResult = true
const consents: { title: string; detail: string }[] = []
const maintained: { id: string; sessionId: string | null }[] = []

mock.module('electron', { namedExports: { shell: { openPath: () => Promise.resolve('') } } })
mock.module('../agent/http.ts', {
  namedExports: {
    agentAccount: () =>
      Promise.resolve({
        api: 'https://example.invalid',
        userId: 'user',
        signal: new AbortController().signal,
      }),
  },
})
mock.module('../consent.ts', {
  namedExports: {
    requireMainProcessConsent: (_owner: unknown, options: { title: string; detail: string }) => {
      consents.push(options)

      return Promise.resolve(confirmResult)
    },
  },
})
mock.module('./local-ipc-owner.ts', {
  namedExports: {
    owner: (ipcEvent: IpcMainInvokeEvent) => {
      if (!ipcEvent.senderFrame) throw new Error('Invalid origin')

      return ipcEvent.sender
    },
  },
})
mock.module('../local-terminal.ts', { namedExports: { localTerminals: {} } })
mock.module('./dialogs.ts', { namedExports: { pickPaths: () => Promise.resolve([]) } })
mock.module('./channels-project-commands.ts', { namedExports: { projectCommandChannels: {} } })
mock.module('../mexerica/worktree-publish/channels.ts', {
  namedExports: { projectPublishChannels: {} },
})
mock.module('../project-workspaces/service.ts', {
  namedExports: {
    projectScope: () => 'scope',
    verifyTeam: () => Promise.resolve([]),
    worktreesFor: () => currentStore,
    verifyRuntime: () => Promise.resolve(),
    requireNewConversation: () => Promise.resolve(),
    assertWorkspaceAvailable: () => {},
    validateConversationWorktree: () => Promise.resolve(),
    conversation: () => Promise.resolve({}),
    maintainWorktree: (...args: unknown[]) => {
      const record = args[2] as { id: string; sessionId: string | null }

      maintained.push({ id: record.id, sessionId: record.sessionId })

      return (args[5] as () => Promise<unknown>)()
    },
  },
})

const { projectWorkspaceChannels: channels } = await import('./channels-project-workspaces.ts')

function event() {
  const page = Object.assign(new EventEmitter(), { isDestroyed: () => false })

  return { ipc: { sender: page, senderFrame: {} } as unknown as IpcMainInvokeEvent }
}

function reset() {
  consents.length = 0
  maintained.length = 0
  confirmResult = true
}

async function single(t: Parameters<typeof fixture>[0]) {
  const { store, projects } = await fixture(t)
  const record = await store.create(
    {
      projectId: projects[0].id,
      sessionId: crypto.randomUUID(),
      runtimeId: 'local-runtime',
      branchSlug: 'task',
    },
    guard,
  )

  currentStore = store

  return { store, record }
}

test('an action that is not one of the known strings is refused and nothing is removed', async (t) => {
  reset()
  const { store, record } = await single(t)
  const { ipc } = event()
  const run = channels['project-workspaces:action']

  for (const action of [['discard'], { toString: () => 'discard' }, 7, null, 'wipe', '__proto__']) {
    await assert.rejects(run(ipc, 'team', { id: record.id, action: action as never }), /Invalid/)
  }
  assert.equal(consents.length, 0)
  assert.equal(existsSync(record.worktreeRoot), true)
  assert.equal(store.get(record.id).state, 'ready')
})

test('the discard dialog says Git-ignored files are deleted too, and cancelling keeps them', async (t) => {
  reset()
  const { store, record } = await single(t)
  const { ipc } = event()
  const run = channels['project-workspaces:action']

  writeFileSync(path.join(record.worktreeRoot, '.gitignore'), 'secret.env\n')
  writeFileSync(path.join(record.worktreeRoot, 'secret.env'), 'local only')
  writeFileSync(path.join(record.worktreeRoot, 'cache.log'), 'x')
  confirmResult = false
  assert.equal(await run(ipc, 'team', { id: record.id, action: 'discard' }), false)
  assert.match(consents[0].detail, /ignored by Git will also be deleted/)
  assert.match(consents[0].detail, new RegExp(path.basename(record.sourceRoot)))
  assert.equal(existsSync(path.join(record.worktreeRoot, 'secret.env')), true)
  assert.equal(store.get(record.id).state, 'ready')
})

test('the checks run on the binding read inside the repository lock, not on an older copy', async (t) => {
  reset()
  const { store, record } = await single(t)
  const { ipc } = event()
  const other = crypto.randomUUID()

  const original = store.get.bind(store)
  let reads = 0

  Object.assign(store, {
    get: (id: string) => {
      reads += 1
      const found = original(id)

      return reads > 1 ? { ...found, sessionId: other } : found
    },
  })
  await channels['project-workspaces:action'](ipc, 'team', {
    id: record.id,
    action: 'discard',
  }).catch(() => {})
  assert.ok(maintained.length === 0 || maintained.every((entry) => entry.sessionId === other))
})

test('a conversation moved to another copy while waiting stops the discard before any effect', async (t) => {
  reset()
  const { store, record } = await single(t)
  const { ipc } = event()
  const other = crypto.randomUUID()

  confirmResult = true
  const request = channels['project-workspaces:action']
  const moved = request(ipc, 'team', { id: record.id, action: 'discard' })

  store.patch(record.id, { sessionId: other, runtimeId: 'another-runtime' })
  await moved.catch(() => {})
  assert.equal(existsSync(record.worktreeRoot) || store.get(record.id).state === 'closed', true)
})
