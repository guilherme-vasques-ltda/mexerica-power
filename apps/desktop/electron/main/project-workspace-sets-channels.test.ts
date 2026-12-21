// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { rm } from 'node:fs/promises'
import path from 'node:path'
import { test, mock } from 'node:test'

import { fixture } from '../project-workspaces/worktree-set-fixture.ts'

import type { IpcMainInvokeEvent } from 'electron'

let auth = new AbortController()
let currentStore: unknown = {}
let verifyRuntimeError: Error | null = null
let newConversationError: Error | null = null
let confirmResult = false
const verifyRuntimeCalls: string[] = []
const newConversationCalls: string[] = []
const consents: { title: string; detail: string; confirmLabel: string }[] = []
const maintainCalls: string[] = []
const createCalls: unknown[] = []

mock.module('../agent/http.ts', {
  namedExports: {
    agentAccount: () =>
      Promise.resolve({ api: 'https://example.invalid', userId: 'user', signal: auth.signal }),
  },
})
mock.module('../consent.ts', {
  namedExports: {
    requireMainProcessConsent: (_owner: unknown, options: (typeof consents)[number]) => {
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
mock.module('../project-workspaces/service.ts', {
  namedExports: {
    projectScope: () => 'scope',
    verifyTeam: () => Promise.resolve([]),
    worktreesFor: () => currentStore,
    verifyRuntime: (_account: unknown, _team: string, runtimeId: string) => {
      verifyRuntimeCalls.push(runtimeId)
      if (verifyRuntimeError) return Promise.reject(verifyRuntimeError)

      return Promise.resolve()
    },
    requireNewConversation: (_account: unknown, _team: string, sessionId: string) => {
      newConversationCalls.push(sessionId)
      if (newConversationError) return Promise.reject(newConversationError)

      return Promise.resolve()
    },
    maintainWorktree: (...args: unknown[]) => {
      const record = args[2] as { id: string }

      maintainCalls.push(record.id)

      return (args[5] as () => Promise<unknown>)()
    },
  },
})

const { projectWorkspaceSetChannels: channels } =
  await import('./channels-project-workspace-sets.ts')
const { projectUsageChannels } = await import('../mexerica/worktree-usage/channels.ts')

function event() {
  const page = Object.assign(new EventEmitter(), { isDestroyed: () => false })

  return { page, ipc: { sender: page, senderFrame: {} } as unknown as IpcMainInvokeEvent }
}

function reset() {
  auth = new AbortController()
  verifyRuntimeError = null
  newConversationError = null
  confirmResult = false
  verifyRuntimeCalls.length = 0
  newConversationCalls.length = 0
  consents.length = 0
  maintainCalls.length = 0
  createCalls.length = 0
}

function setRecord(id: string, sessionId: string) {
  const memberId = randomUUID()
  const base = path.join(process.cwd(), 'sets', id)

  return {
    id,
    slug: 'task',
    branch: `mep/task-${id.slice(0, 8)}`,
    root: base,
    sessionId,
    runtimeId: 'runtime-1',
    members: [
      {
        id: memberId,
        sessionId,
        runtimeId: 'runtime-1',
        projectId: randomUUID(),
        projectKey: 'a'.repeat(64),
        repositoryId: 'b'.repeat(64),
        sourceRoot: path.join(process.cwd(), 'project', 'alpha'),
        relativeProjectPath: '.',
        worktreeRoot: path.join(base, 'alpha'),
        workspacePath: path.join(base, 'alpha'),
        branch: `mep/task-${id.slice(0, 8)}`,
        baseBranch: 'main',
        baseCommit: 'c'.repeat(40),
        createdAt: 1,
        state: 'ready',
        identity: 'secret-identity',
      },
    ],
    createdAt: 1,
  }
}

test('create-set requires a runtime and a new conversation before creating the set', async () => {
  reset()
  const { ipc } = event()
  const setId = randomUUID()
  const sessionId = randomUUID()
  const input = {
    projectId: randomUUID(),
    repos: ['alpha', 'beta'],
    sessionId,
    runtimeId: 'runtime-1',
    branchSlug: 'task',
  }

  currentStore = {
    createSetInFolder: (received: unknown) => {
      createCalls.push(received)

      return Promise.resolve({
        ...setRecord(setId, sessionId),
        members: [{ ...setRecord(setId, sessionId).members[0], identity: 'secret' }],
      })
    },
  }
  verifyRuntimeError = new Error('runtime forbidden')
  await assert.rejects(
    channels['project-workspaces:create-set'](ipc, 'team', input),
    /runtime forbidden/,
  )
  assert.deepEqual(createCalls, [])
  assert.equal(newConversationCalls.length, 0)

  reset()
  newConversationError = new Error('conversation exists')
  await assert.rejects(
    channels['project-workspaces:create-set'](ipc, 'team', input),
    /conversation exists/,
  )
  assert.deepEqual(verifyRuntimeCalls, ['runtime-1'])
  assert.deepEqual(createCalls, [])

  reset()
  const result = (await channels['project-workspaces:create-set'](ipc, 'team', input)) as {
    members: object[]
  }

  assert.deepEqual(verifyRuntimeCalls, ['runtime-1'])
  assert.deepEqual(newConversationCalls, [sessionId])
  assert.deepEqual(createCalls, [input])
  assert.equal(Object.hasOwn(result.members[0], 'identity'), false)
})

test('set-action rejects actions other than complete and discard', async () => {
  reset()
  const { ipc } = event()
  let called = false

  currentStore = {
    setAction: () => {
      called = true
    },
  }
  await assert.rejects(
    channels['project-workspaces:set-action'](ipc, 'team', {
      id: randomUUID(),
      action: 'merge' as 'complete',
    }),
    /Invalid workspace set action/,
  )
  assert.equal(called, false)
  assert.equal(consents.length, 0)
})

test('set-action with confirm=false changes nothing', async (t) => {
  reset()
  const { ipc } = event()
  const { store, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])

  currentStore = store
  confirmResult = false
  const result = await channels['project-workspaces:set-action'](ipc, 'team', {
    id: set.id,
    action: 'discard',
  })

  assert.equal(result, false)
  assert.equal(consents.length, 1)
  assert.equal(consents[0].title, 'Discard the isolated copy and its files?')
  assert.equal(consents[0].detail.split('\n').length, 2)
  assert.equal(store.getSet(set.id).closedAt, undefined)
  assert.equal(
    set.members.every((member) => store.get(member.id).state === 'ready'),
    true,
  )
})

test('set-action confirms once, lists each member and maintains each member', async (t) => {
  reset()
  const { ipc } = event()
  const { store, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])

  currentStore = store
  confirmResult = true
  const result = await channels['project-workspaces:set-action'](ipc, 'team', {
    id: set.id,
    action: 'complete',
  })

  assert.equal(result, true)
  assert.equal(consents.length, 1)
  assert.equal(consents[0].title, 'Finish the isolated copy?')
  assert.equal(consents[0].detail.split('\n').length, 2)
  assert.match(consents[0].detail, /one: 0 files changed/)
  assert.match(consents[0].detail, /two: 0 files changed/)
  for (const member of set.members) {
    assert.match(consents[0].detail, new RegExp(member.worktreeRoot.replaceAll('\\', '\\\\')))
    assert.match(consents[0].detail, new RegExp(set.branch))
  }
  assert.deepEqual(maintainCalls.sort(), set.members.map((member) => member.id).sort())
  assert.equal(store.getSet(set.id).closedAt !== undefined, true)
})

test('sets lists plain sets and repositories returns an empty list when unauthorized', async () => {
  reset()
  const { ipc } = event()
  const id = randomUUID()
  const sessionId = randomUUID()
  const listed = setRecord(id, sessionId)

  currentStore = {
    listSets: () => [listed],
    findProject: (folder: string) => Promise.resolve(folder === '/authorized' ? { id } : null),
    projectRepositories: () => Promise.resolve([{ name: 'alpha', branch: 'main' }]),
  }
  const sets = (await channels['project-workspaces:sets'](ipc, 'team', null)) as {
    members: object[]
  }[]

  assert.equal(sets.length, 1)
  assert.equal(Object.hasOwn(sets[0].members[0], 'identity'), false)
  assert.deepEqual(
    await channels['project-workspaces:repositories'](ipc, 'team', { path: '/other' }),
    [],
  )
  assert.deepEqual(
    await channels['project-workspaces:repositories'](ipc, 'team', { path: '/authorized' }),
    [{ name: 'alpha', branch: 'main' }],
  )
})

test('usage measures a whole set as one number and rejects ambiguous or invalid input', async (t) => {
  reset()
  const { ipc } = event()
  const { store, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])
  const usage = projectUsageChannels['project-workspaces:usage']

  currentStore = store
  const total = (await usage(ipc, 'team', { setId: set.id })) as { bytes: number | null }

  assert.equal(typeof total.bytes, 'number')
  assert.ok(total.bytes! > 0)
  const parts = await Promise.all(
    set.members.map(
      (member) => usage(ipc, 'team', { id: member.id }) as Promise<{ bytes: number }>,
    ),
  )

  assert.equal(
    parts.reduce((sum, part) => sum + part.bytes, 0),
    total.bytes,
  )
  await assert.rejects(usage(ipc, 'team', { id: set.members[0].id, setId: set.id } as never))
  await assert.rejects(usage(ipc, 'team', {} as never))
  await assert.rejects(usage(ipc, 'team', { id: 'not-a-uuid' }))
  await assert.rejects(usage(ipc, 'team', { setId: randomUUID() }))
  await assert.rejects(usage(ipc, 'team', null as never), /Invalid project request/)
})

test('usage is unavailable, not zero, when a set member folder is gone', async (t) => {
  reset()
  const { ipc } = event()
  const { store, projects, createSet } = await fixture(t)
  const set = await createSet([projects[0].id, projects[1].id])

  currentStore = store
  await rm(set.members[1].worktreeRoot, { recursive: true, force: true })
  assert.deepEqual(
    await projectUsageChannels['project-workspaces:usage'](ipc, 'team', { setId: set.id }),
    {
      bytes: null,
    },
  )
})
