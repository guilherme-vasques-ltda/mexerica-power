import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isAccountGone } from '../../src/api/errors.ts'
import { driveRequest } from '../../src/mexerica/drive/paths.ts'
import { accountGone } from '../account-request.ts'
import { AccountChangedError } from '../auth-session.ts'

import type { DriveOperation, DriveTarget } from '../../src/mexerica/drive/contract'
import type { IpcMainInvokeEvent } from 'electron'

const api = 'https://drive.invalid/base'
const target = { scope: 'personal' } as const
const download = { kind: 'download', target, id: 'file', name: 'doc.md' } as const
const upload = {
  kind: 'upload',
  userId: 'ana',
  target,
  folder: 'work',
  name: 'doc.md',
  bytes: new ArrayBuffer(4),
  contentType: 'text/plain',
} as const

test('Drive routes preserve scope and reject unknown targets, path injection and invalid versions', () => {
  const paths: [DriveTarget, string][] = [
    [target, '/agent/teams/team/personal/mexerica-storage/files?folder=a%2Fb%3F%26'],
    [{ scope: 'team' }, '/agent/teams/team/mexerica-storage/files?folder=a%2Fb%3F%26'],
    [
      { scope: 'group', ref: 'my-room' },
      '/agent/channels/my-room/mexerica-storage/files?teamId=team&folder=a%2Fb%3F%26',
    ],
    [
      { scope: 'bot', ref: 'bot' },
      '/agent/bots/bot/mexerica-storage/files?teamId=team&folder=a%2Fb%3F%26',
    ],
  ]

  for (const [space, path] of paths) {
    assert.deepEqual(driveRequest('team', { kind: 'fileInfo', target: space, id: 'linked' }), {
      method: 'GET',
      path: path.split('?')[0] + '/linked' + (space.ref ? '?teamId=team' : ''),
    })
    assert.deepEqual(driveRequest('team', { kind: 'files', target: space, folder: 'a/b?&' }), {
      method: 'GET',
      path,
    })
  }
  assert.throws(() => driveRequest('..', download))
  assert.throws(() => driveRequest('team', { ...download, id: 'f?other' }))
  assert.throws(() => driveRequest('team', { ...download, target: { scope: 'group' } }))
  assert.throws(() => driveRequest('team', { kind: 'read', id: 'doc', version: 0 }))
  assert.throws(() => driveRequest('team', { kind: 'read', id: 'doc', version: Infinity }))
  assert.throws(() => driveRequest('team', { ...upload, bytes: {} as ArrayBuffer }))
  assert.equal(
    driveRequest('team', { kind: 'read', id: 'doc', version: 'wiki' }).path,
    '/agent/teams/team/drive/documents/doc?version=wiki',
  )
  assert.throws(() => driveRequest('team', { kind: 'access', id: 'doc?other', wiki: false }))
  assert.equal(
    driveRequest('team', { kind: 'access', id: 'doc', wiki: true }).path,
    '/agent/teams/team/drive/documents/doc?accessOnly=true&version=wiki',
  )
  assert.deepEqual(driveRequest('team', { kind: 'hosts' }), {
    method: 'GET',
    path: '/agent/teams/team/drive/hosts',
  })
  assert.deepEqual(driveRequest('team', upload).body, {
    size: 4,
    contentType: 'text/plain',
    name: 'doc.md',
    folder: 'work',
  })
})

test('the read-only browser has distinct scoped GET routes and no legacy fallback', () => {
  assert.deepEqual(driveRequest('team', { kind: 'browser' }), {
    method: 'GET',
    path: '/agent/teams/team/drive/browser',
  })
  assert.deepEqual(driveRequest('team', { kind: 'browserFiles', target, folder: 'a/b ?' }), {
    method: 'GET',
    path: '/agent/teams/team/drive/browser/personal/files?folder=a%2Fb+%3F',
  })
  assert.deepEqual(driveRequest('team', { kind: 'browserDocuments' }), {
    method: 'GET',
    path: '/agent/teams/team/drive/browser/documents',
  })
  assert.throws(() =>
    driveRequest('team', { kind: 'browserFiles', folder: '', target: { scope: 'group' } }),
  )
})

test('folder and file changes go to the space of each scope, with names in the body', () => {
  const group = { scope: 'group', ref: 'room' } as const
  const space = '/agent/channels/room/mexerica-storage'

  assert.deepEqual(driveRequest('team', { kind: 'createFolder', target: group, folder: 'a/b' }), {
    method: 'POST',
    path: `${space}/folders?teamId=team`,
    body: { folder: 'a/b' },
  })
  assert.deepEqual(driveRequest('team', { kind: 'renameFolder', target, folder: 'a', to: 'b?&' }), {
    method: 'PATCH',
    path: '/agent/teams/team/personal/mexerica-storage/folders',
    body: { folder: 'a', to: 'b?&' },
  })
  assert.deepEqual(driveRequest('team', { kind: 'deleteFolder', target: group, folder: 'a&b' }), {
    method: 'DELETE',
    path: `${space}/folders?teamId=team&folder=a%26b`,
  })
  assert.deepEqual(
    driveRequest('team', { kind: 'changeFile', target: { scope: 'team' }, id: 'f', folder: '' }),
    {
      method: 'PATCH',
      path: '/agent/teams/team/mexerica-storage/files/f',
      body: { folder: '' },
    },
  )
  assert.deepEqual(driveRequest('team', { kind: 'restoreFile', target, id: 'f' }), {
    method: 'POST',
    path: '/agent/teams/team/personal/mexerica-storage/files/f/restore',
  })
  assert.equal(
    driveRequest('team', { kind: 'trash', target }).path,
    '/agent/teams/team/personal/mexerica-storage/files?trash=true',
  )
  assert.throws(() => driveRequest('team', { kind: 'trashFile', target, id: '../x' }))
  assert.deepEqual(
    driveRequest('team', { kind: 'copyFile', target: group, id: 'f', folder: 'a' }),
    { method: 'POST', path: `${space}/files/f/copy?teamId=team`, body: { folder: 'a' } },
  )
  assert.deepEqual(
    driveRequest('team', {
      kind: 'createPublicLink',
      target,
      link: { kind: 'folder', item: 'a/b' },
    }),
    {
      method: 'POST',
      path: '/agent/teams/team/personal/mexerica-storage/links',
      body: { kind: 'folder', item: 'a/b' },
    },
  )
  assert.deepEqual(driveRequest('team', { kind: 'publicLinks', target: group, inventory: true }), {
    method: 'GET',
    path: `${space}/links?teamId=team&inventory=true`,
  })
  assert.deepEqual(driveRequest('team', { kind: 'deletePublicLink', target: group, id: 'l' }), {
    method: 'DELETE',
    path: `${space}/links/l?teamId=team`,
  })
  assert.throws(() => driveRequest('team', { kind: 'deletePublicLink', target, id: '../x' }))
})

class HttpError extends Error {
  status = 409
}

test('main pins the account, preserves edit conflicts and only transfers signed objects at its own origin', async (t) => {
  const controller = new AbortController()
  const account = { api, userId: 'ana', signal: controller.signal }
  const ticket = `${api}/mexerica-storage/objects/ticket`
  let url = 'https://other.invalid/mexerica-storage/objects/ticket'
  let canceled = true
  let signedOut = false
  let left: Error | undefined
  let calls = 0
  const files: unknown[][] = []
  const puts: unknown[][] = []

  t.mock.module('electron', {
    namedExports: {
      BrowserWindow: { fromWebContents: () => null },
      dialog: { showSaveDialog: async () => ({ canceled, filePath: 'simulated.md' }) },
    },
  })
  t.mock.module('../account-request.ts', {
    namedExports: {
      accountGone,
      accountFailure: (_account: unknown, error: unknown) => left ?? error,
      accountSignal: () => controller.signal,
      stillCurrent: () => controller.signal.throwIfAborted(),
    },
  })
  t.mock.module('../agent/http.ts', {
    namedExports: {
      agentAccount: async () => {
        if (signedOut) throw new Error('Not signed in')

        return account
      },
      AtlasHttpError: HttpError,
      httpRefusal: async () => new HttpError('Refused'),
      callJson: async (
        method: string,
        path: string,
        body: unknown,
        _timeout: number,
        context: unknown,
      ) => {
        assert.equal(context, account)
        calls++
        if (method === 'PATCH') {
          assert.deepEqual(body, { version: 1, change: { action: 'archive', expectedSequence: 7 } })
          throw new HttpError('Conflict')
        }
        if (path.endsWith('/withdraw')) {
          assert.equal(method, 'POST')
          assert.deepEqual(body, { withdrawKey: 'opaque-key' })

          return { ok: true }
        }

        return method === 'POST' ? { upload: { url } } : { url }
      },
    },
  })
  t.mock.module('./bot-download.ts', {
    namedExports: {
      saveDownload: async (...args: unknown[]) => {
        files.push(args)
      },
    },
  })
  t.mock.method(globalThis, 'fetch', async (...args: unknown[]) => {
    puts.push(args)
    if (left) throw new DOMException('This operation was aborted', 'AbortError')

    return new Response(null, { status: 204 })
  })
  const { driveHandler } = await import('./drive.ts')
  const handler = driveHandler((name) => name)
  const invoke = (op: DriveOperation) => handler({} as IpcMainInvokeEvent, 'team', op)

  assert.deepEqual(await invoke(download), { ok: true, value: false })
  assert.equal(calls, 0)
  canceled = false
  assert.equal((await invoke(download)).ok, false)
  assert.equal((await invoke(upload)).ok, false)
  assert.equal(files.length, 0)
  assert.equal(puts.length, 0)
  url = ticket
  assert.deepEqual(await invoke(download), { ok: true, value: true })
  assert.deepEqual(files, [[account, ticket, 'simulated.md']])
  assert.deepEqual(await invoke(upload), { ok: true, value: true })
  assert.deepEqual(puts, [
    [ticket, { method: 'PUT', body: upload.bytes, redirect: 'error', signal: controller.signal }],
  ])
  // Chosen by one account, a file never goes out as the next; the page knows to keep quiet.
  const asked = calls
  const other = await invoke({ ...upload, userId: 'bia' })

  assert.ok(!other.ok && isAccountGone(new Error(other.message)))
  assert.equal(calls, asked)
  assert.equal(puts.length, 1)
  assert.deepEqual(
    await invoke({
      kind: 'change',
      version: 1,
      id: 'doc',
      change: { action: 'archive', expectedSequence: 7 },
    }),
    { ok: false, status: 409, message: 'Conflict' },
  )
  assert.deepEqual(await invoke({ kind: 'withdraw', id: 'doc', withdrawKey: 'opaque-key' }), {
    ok: true,
    value: { ok: true },
  })
  signedOut = true
  const out = await invoke(upload)

  assert.ok(!out.ok && isAccountGone(new Error(out.message)))
  signedOut = false
  left = new AccountChangedError()
  const cut = await invoke(upload)

  assert.ok(!cut.ok && isAccountGone(new Error(cut.message)))
  left = undefined
  controller.abort()
  const before = calls

  assert.equal((await invoke(download)).ok, false)
  assert.equal(calls, before)
})

test('management sequences stay inside the action and Wiki withdrawal has its own POST', () => {
  for (const action of ['share', 'archive', 'restore', 'publish', 'unpublish'] as const) {
    const change =
      action === 'share'
        ? { action, expectedSequence: 7, grants: [] }
        : { action, expectedSequence: 7 }

    assert.deepEqual(driveRequest('team', { kind: 'change', id: 'doc', version: 1, change }).body, {
      version: 1,
      change,
    })
  }
  assert.deepEqual(
    driveRequest('team', { kind: 'withdraw', id: 'doc', withdrawKey: 'opaque-key' }),
    {
      method: 'POST',
      path: '/agent/teams/team/drive/documents/doc/withdraw',
      body: { withdrawKey: 'opaque-key' },
    },
  )
})

test('moving a document and dropping its old copies are their own POSTs', () => {
  assert.deepEqual(driveRequest('team', { kind: 'move', id: 'doc', expectedSequence: 7 }), {
    method: 'POST',
    path: '/agent/teams/team/drive/documents/doc/move',
    body: { expectedSequence: 7 },
  })
  assert.deepEqual(driveRequest('team', { kind: 'confirmMove', id: 'doc', expectedSequence: 8 }), {
    method: 'POST',
    path: '/agent/teams/team/drive/documents/doc/move/confirm',
    body: { expectedSequence: 8 },
  })
  assert.throws(() => driveRequest('team', { kind: 'move', id: 'doc', expectedSequence: 0 }))
})
