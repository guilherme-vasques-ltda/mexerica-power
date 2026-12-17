import assert from 'node:assert/strict'
import { test } from 'node:test'

import { workspaceEdits } from './workspace-edits.ts'

import type { EditHost, FileVersion } from './workspace-edits.ts'

function fixture() {
  const scope = {
    owner: 'owner',
    actor: 'owner',
    team: 'team',
    chat: 'chat',
    turn: 'turn',
    device: 'local',
    deviceOwner: 'owner',
    folder: '01234567-89ab-cdef-0123-456789abcdef',
    offerHash: 'a'.repeat(64),
    requestId: 'request',
    mode: 'automatic',
    turnOrigin: 'owner',
  } as const
  const files = new Map<string, FileVersion>([
    ['file.txt', { text: 'old\n', mode: 0o640 }],
    ['task.sh', { text: 'old\n', mode: 0o755 }],
  ])
  const records = new Map<string, string>()
  const calls: string[] = []
  const host: EditHost = {
    current: () => scope,
    read: async (path) => files.get(path) ?? null,
    plan: async (_operation, _before, input) =>
      'content' in input ? input.content : input.newText,
    classify: () => 'safe-to-display',
    approve: async ({ hash }) => {
      calls.push('ask')

      return { hash, user: scope.owner }
    },
    backup: {
      get: async (id) => records.get(id) ?? null,
      set: async (id, text) => {
        records.set(id, text)
        calls.push('backup')
      },
      delete: async (id) => {
        records.delete(id)
      },
    },
    apply: async (path, before, after) => {
      assert.deepEqual(files.get(path) ?? null, before)
      calls.push('apply')
      if (after) files.set(path, after)
      else files.delete(path)
    },
  }

  return { scope, host, files, records, calls }
}

const request = { operation: 'write', path: 'file.txt', input: { content: 'new\n' } } as const

test('ordinary changes are backed up before writing and can be undone from a new host', async () => {
  const { host, files, calls, scope } = fixture()
  const summary = await workspaceEdits(host).perform(request)

  assert.deepEqual(calls.slice(0, 2), ['backup', 'apply'])
  assert.deepEqual(files.get(request.path), { text: 'new\n', mode: 0o640 })
  assert.equal(summary.added, 1)
  assert.equal(summary.removed, 1)
  assert.equal(JSON.stringify(summary).includes('old\n'), false)
  await assert.rejects(workspaceEdits(host).perform(request))
  await workspaceEdits(host).undo(scope.requestId)
  assert.deepEqual(files.get(request.path), { text: 'old\n', mode: 0o640 })
  await assert.rejects(workspaceEdits(host).undo(scope.requestId))
  await assert.rejects(workspaceEdits(host).perform(request))
})

test('sensitive edits require the exact approval, including the latest file and turn', async () => {
  for (const change of ['hash', 'owner', 'file', 'turn', 'cancel']) {
    const { host, scope, files, calls } = fixture()

    host.approve = async ({ hash }) => {
      if (change === 'file') files.set('task.sh', { text: 'changed', mode: 0o755 })
      if (change === 'turn') host.current = () => ({ ...scope, turn: 'next' })
      if (change === 'cancel') return null

      return {
        hash: change === 'hash' ? 'other' : hash,
        user: change === 'owner' ? 'guest' : 'owner',
      }
    }
    await assert.rejects(workspaceEdits(host).perform({ ...request, path: 'task.sh' }))
    assert.equal(calls.includes('apply'), false)
  }
})

test('full access highlights executable files but does not waive backup or private-content checks', async () => {
  for (const change of ['full', 'private', 'no-backup', 'unknown', 'unavailable']) {
    const { host, scope, calls } = fixture()

    host.current = () => ({ ...scope, mode: 'full-access' })
    if (change === 'private' || change === 'unknown') host.classify = () => change
    if (change === 'no-backup')
      host.backup.set = async () => {
        throw new Error('unavailable')
      }
    if (change === 'unavailable') host.current = () => null
    const result = workspaceEdits(host).perform({ ...request, path: 'task.sh' })

    if (change === 'full') assert.ok((await result).alerts.includes('special-target'))
    else await assert.rejects(result)
    assert.equal(calls.includes('ask'), false)
    assert.equal(calls.includes('apply'), change === 'full')
  }
})

test('undo refuses a new version or another account and never follows a model-provided path', async () => {
  const { scope, host, files } = fixture()
  const changes = workspaceEdits(host)

  await assert.rejects(changes.perform({ ...request, path: '../file.txt' }))
  await assert.rejects(changes.perform({ ...request, path: '.git/config' }))
  await changes.perform(request)
  host.current = () => ({ ...scope, owner: 'another' })
  await assert.rejects(changes.undo(scope.requestId))
  host.current = () => scope
  files.set(request.path, { text: 'mine', mode: 0o600 })
  await assert.rejects(changes.undo(scope.requestId))
  assert.equal(files.get(request.path)?.text, 'mine')
})

test('an interrupted apply cannot authorize undo against a later matching file or repeat the request', async () => {
  const { host, files, scope } = fixture()

  host.apply = () => Promise.reject(new Error('interrupted'))
  await assert.rejects(workspaceEdits(host).perform(request))
  files.set(request.path, { text: 'new\n', mode: 0o640 })
  let writes = 0

  host.apply = async () => {
    writes++
  }
  await assert.rejects(workspaceEdits(host).undo(scope.requestId))
  await assert.rejects(workspaceEdits(host).perform(request))
  assert.equal(writes, 0)
})
