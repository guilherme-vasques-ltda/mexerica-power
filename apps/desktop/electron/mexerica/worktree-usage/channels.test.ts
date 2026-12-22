// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { before, test, mock } from 'node:test'

import { fixture, guard } from '../../project-workspaces/worktree-set-fixture.ts'

import type { WorktreeRecord } from '../../../src/mexerica/project-workspaces/contract.ts'
import type { IpcMainInvokeEvent } from 'electron'

let currentStore: unknown = {}
let projectUsageChannels: typeof import('./channels.ts').projectUsageChannels

const stopped: string[] = []
const forbid = (name: string) => () => {
  stopped.push(name)
  throw new Error(`${name} must not be called`)
}

before(async () => {
  mock.module('electron', { namedExports: { app: { getPath: () => '/tmp' }, shell: {} } })
  mock.module('../../agent/http.ts', {
    namedExports: {
      agentAccount: () =>
        Promise.resolve({
          api: 'https://example.invalid',
          userId: 'user',
          signal: new AbortController().signal,
        }),
    },
  })
  mock.module('../../consent.ts', {
    namedExports: { requireMainProcessConsent: forbid('consent') },
  })
  mock.module('../../main/local-ipc-owner.ts', {
    namedExports: { owner: (ipcEvent: IpcMainInvokeEvent) => ipcEvent.sender },
  })
  mock.module('../../local-terminal.ts', {
    namedExports: {
      localTerminals: { closeDirectories: forbid('terminals'), inDirectories: forbid('terminals') },
    },
  })
  mock.module('../../project-workspaces/command-processes.ts', {
    namedExports: { processes: { stopMatching: forbid('processes'), active: forbid('processes') } },
  })
  mock.module('../../project-workspaces/service.ts', {
    namedExports: {
      projectScope: () => 'scope',
      verifyTeam: () => Promise.resolve([]),
      worktreesFor: () => currentStore,
    },
  })
  ;({ projectUsageChannels } = await import('./channels.ts'))
})

function event() {
  const page = Object.assign(new EventEmitter(), { isDestroyed: () => false })

  return { sender: page, senderFrame: {} } as unknown as IpcMainInvokeEvent
}

function snapshot(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true, recursive: true })
    .map((entry) => {
      const file = path.join(entry.parentPath, entry.name)
      const stat = statSync(file)

      return `${file}:${String(stat.mtimeMs)}:${String(stat.size)}:${
        entry.isFile() ? readFileSync(file, 'utf8').length : 0
      }`
    })
    .sort()
}

test('a valid request measures one authorized copy; a bad one is refused and changes nothing', async (t) => {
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
  const before = snapshot(store.directory)
  const registry = JSON.stringify(store.registry.read())
  const run = projectUsageChannels['project-workspaces:usage']

  currentStore = store
  const listed = await run(event(), 'team', { id: record.id })

  assert.ok(typeof listed === 'object' && listed !== null && 'bytes' in listed)
  for (const bad of [
    null,
    'text',
    7,
    {},
    { id: 7 },
    { id: ['x'] },
    { id: '__proto__' },
    { id: crypto.randomUUID() },
    { setId: record.id },
  ])
    await assert.rejects(run(event(), 'team', bad as never))
  assert.deepEqual(snapshot(store.directory), before)
  assert.equal(JSON.stringify(store.registry.read()), registry)
  assert.deepEqual(stopped, [])
})

test('listing the copies returns what was recorded without checking folders or writing', async (t) => {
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

  t.mock.method(store, 'reconcile', forbid('reconcile'))
  currentStore = store
  const before = snapshot(store.directory)
  const listed = (await projectUsageChannels['project-workspaces:copies'](
    event(),
    'team',
    {},
  )) as WorktreeRecord[]

  assert.deepEqual(
    listed.map((copy) => copy.id),
    [record.id],
  )
  assert.equal('identity' in listed[0], false)
  assert.deepEqual(snapshot(store.directory), before)
  assert.deepEqual(stopped, [])
})
