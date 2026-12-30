import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseStorageCapabilities } from './contract.ts'
import { DEVICE_OFF, runStoragePlace, storagePlaceRequest } from './places.ts'

import type { StorageRequest } from './client.ts'

const FILE = {
  id: 'f1',
  folder: 'backups',
  name: 'backup-2026-12-06T10h00.json',
  size: 2000,
  contentType: 'application/json',
  state: 'ready',
  origin: { kind: 'backup' },
  createdAt: '2026-12-06T10:00:00.000Z',
  updatedAt: '2026-12-06T10:00:00.000Z',
}
const MOVE = {
  id: 'm1',
  state: 'copied',
  to: { provider: 's3', connectionId: 'c1', bucket: 'meu-balde' },
  files: { moved: { files: 3, bytes: 30 }, failed: { files: 1, bytes: 5 } },
  oldCopies: 3,
  failures: [{ fileId: 'f9', name: 'grande.zip', reason: 'copy_failed', retrying: true }],
  createdAt: '2026-12-06T10:00:00.000Z',
  updatedAt: '2026-12-06T10:00:00.000Z',
}

/** Answers each request with what `route` returns for it, recording what was asked. */
function server(route: () => unknown) {
  const seen: string[] = []
  const request: StorageRequest = async (method, path, body) => {
    seen.push(
      body === undefined ? `${method} ${path}` : `${method} ${path} ${JSON.stringify(body)}`,
    )

    return route()
  }

  return { request, seen }
}

test('an old server, or one without s3, backup or device, announces none of the new screens', () => {
  for (const raw of [null, {}, { botStorage: true }, { botStorage: true, botStorageMove: 'yes' }]) {
    const capabilities = parseStorageCapabilities(raw)

    assert.equal(capabilities.move, undefined)
    assert.equal(capabilities.backup, undefined)
    assert.equal(capabilities.device, undefined)
  }
  assert.deepEqual(parseStorageCapabilities({ botStorageMove: true, botStorageBackup: true }), {
    botStorage: false,
    shared: false,
    quota: false,
  })
})

test('a newer server: each capability shows its own screen and unknown keys are ignored', () => {
  assert.deepEqual(
    parseStorageCapabilities({
      botStorage: true,
      botStorageS3: true,
      botStorageMove: true,
      botStorageBackup: true,
      botStorageDevice: true,
      botStorageSomethingNew: true,
    }),
    { botStorage: true, shared: false, quota: false, move: true, backup: true, device: true },
  )
})

test('moves count files, keep old copies and failures, and skip what the app cannot read', async () => {
  const { request } = server(() => ({
    moves: [{ ...MOVE, somethingNew: { a: 1 } }, { ...MOVE, id: 'm2', state: 'paused' }, 7],
  }))

  assert.deepEqual(await runStoragePlace(request, 'team', { kind: 'moves' }), [
    {
      id: 'm1',
      state: 'copied',
      stoppedByChange: false,
      total: 4,
      copied: 3,
      oldCopies: 3,
      failures: [{ fileId: 'f9', name: 'grande.zip', retrying: true }],
      createdAt: MOVE.createdAt,
    },
  ])
})

test('a move stopped because the destination changed says so', async () => {
  const { request } = server(() => ({
    move: { ...MOVE, state: 'cancelled', reason: 'destination_changed', to: { provider: 'r2' } },
  }))
  const move = await runStoragePlace(request, 'team', { kind: 'cancelMove', moveId: 'm1' })

  assert.equal(move?.stoppedByChange, true)
})

test('each move request goes to its own route, and an unsafe id is refused', () => {
  const ops = [
    { kind: 'moves' },
    { kind: 'startMove' },
    { kind: 'confirmMove', moveId: 'm1' },
    { kind: 'cancelMove', moveId: 'm1' },
  ] as const

  assert.deepEqual(
    ops.map((op) => {
      const { method, path } = storagePlaceRequest('team', op)

      return `${method} ${path}`
    }),
    [
      'GET /agent/teams/team/mexerica-storage/moves',
      'POST /agent/teams/team/mexerica-storage/moves',
      'POST /agent/teams/team/mexerica-storage/moves/m1/confirm',
      'POST /agent/teams/team/mexerica-storage/moves/m1/cancel',
    ],
  )
  assert.throws(() => storagePlaceRequest('../x', { kind: 'moves' }))
})

test('a backup returns its file and adds up what was left out; unknown fields are ignored', async () => {
  const { request, seen } = server(() => ({
    file: { ...FILE, somethingNew: true },
    left: { memories: 2, routines: 1, notes: 'x' },
    extra: 1,
  }))
  const copy = await runStoragePlace(request, 'team', { kind: 'backup', bot: 'bot' })

  assert.equal(copy?.file.name, FILE.name)
  assert.equal(copy?.left, 3)
  assert.deepEqual(seen, ['POST /agent/bots/bot/mexerica-storage/backup?teamId=team {}'])
})

test('the export sends one conversation only when asked, and reads a plain count left out', async () => {
  const { request, seen } = server(() => ({
    file: { ...FILE, folder: 'conversas' },
    left: 1,
  }))
  const all = await runStoragePlace(request, 'team', { kind: 'exportConversations', bot: 'bot' })

  const scoped = await runStoragePlace(request, 'team', {
    kind: 'exportConversations',
    bot: 'bot',
    conversationId: 'c7',
  })

  assert.equal(all?.left, 1)
  assert.equal(scoped?.left, 1)
  assert.equal(scoped?.leftMessages, undefined)
  assert.deepEqual(seen, [
    'POST /agent/bots/bot/mexerica-storage/conversations/export?teamId=team {}',
    'POST /agent/bots/bot/mexerica-storage/conversations/export?teamId=team {"conversationId":"c7"}',
  ])
})

test('an empty or malformed selection can never fall back to exporting every conversation', async () => {
  const { request, seen } = server(() => ({}))

  for (const conversationId of ['', ' ', '../c7']) {
    await assert.rejects(
      runStoragePlace(request, 'team', { kind: 'exportConversations', bot: 'bot', conversationId }),
    )
  }
  assert.deepEqual(seen, [])
})

test('a scoped copy distinguishes omitted messages and an omitted conversation', async () => {
  const op = { kind: 'exportConversations', bot: 'bot', conversationId: 'c7' } as const
  const file = { ...FILE, folder: 'conversas' }

  for (const fixture of [
    { counts: { conversations: 0, messages: 12, future: 3 }, total: 12, messages: 12 },
    { counts: { conversations: 1, messages: 0 }, total: 1, messages: undefined },
    { counts: { conversations: 0, messages: 0 }, total: 0, messages: 0 },
  ]) {
    const { request } = server(() => ({ file, left: fixture.counts }))
    const copy = await runStoragePlace(request, 'team', op)

    assert.equal(copy?.left, fixture.total)
    assert.equal(copy?.leftMessages, fixture.messages)
  }

  for (const body of [
    { file },
    { file, left: { conversations: 0, messages: '12' } },
    { file: { ...file, state: 'pending' }, left: 0 },
  ]) {
    const { request } = server(() => body)

    assert.equal(await runStoragePlace(request, 'team', op), null)
  }
})

test('an answer without a readable file is dropped, never shown half', async () => {
  const { request } = server(() => ({ left: 0 }))

  assert.equal(await runStoragePlace(request, 'team', { kind: 'backup', bot: 'bot' }), null)
})

test('the computer-off code is the one the device storage answers with', () => {
  assert.equal(DEVICE_OFF, 'storage_unavailable')
})
