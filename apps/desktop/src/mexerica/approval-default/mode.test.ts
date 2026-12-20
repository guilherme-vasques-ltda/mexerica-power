import assert from 'node:assert/strict'
import { test } from 'node:test'

import { PERMISSION_MODE_KEY, writeDefaultPermissionMode } from '../../lib/permissionMode.ts'

import {
  APPROVAL_NOTICE_KEY,
  onDefaultPermissionModeSaved,
  resolveDefaultPermissionMode,
  saveDefaultPermissionMode,
  takeApprovalNotice,
} from './mode.ts'

function fakeStorage(initial?: Record<string, string>) {
  const map = new Map(Object.entries(initial ?? {}))

  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    dump: () => Object.fromEntries(map),
  }
}

const throwing = {
  getItem: (): string | null => {
    throw new Error('denied')
  },
  setItem: (): void => {
    throw new Error('denied')
  },
}

const noticed = () => fakeStorage({ [APPROVAL_NOTICE_KEY]: '1' })

test('nothing saved: automatic approval only where the server checks destructive commands', () => {
  assert.equal(resolveDefaultPermissionMode(noticed(), true), 'bypass')
  assert.equal(resolveDefaultPermissionMode(noticed(), false), 'auto')
})

test('nothing saved and a notice that could not be kept: it asks first', () => {
  const keepsNothing = { getItem: () => null, setItem: () => undefined }
  const refusesWrites = {
    getItem: () => null,
    setItem: (): void => {
      throw new Error('quota')
    },
  }

  for (const storage of [keepsNothing, refusesWrites]) {
    takeApprovalNotice(storage, true)
    assert.equal(resolveDefaultPermissionMode(storage, true), 'auto')
  }
})

test('a pick made in any composer reaches every other composer and Settings', () => {
  const storage = noticed()
  const seen: string[] = []
  const stops = [1, 2].map(() =>
    onDefaultPermissionModeSaved(() => seen.push(resolveDefaultPermissionMode(storage, true))),
  )

  writeDefaultPermissionMode(storage, 'auto')
  for (const stop of stops) stop()
  assert.deepEqual(seen, ['auto', 'auto'])
})

test('a saved pick wins over the server either way', () => {
  for (const guarded of [true, false]) {
    assert.equal(
      resolveDefaultPermissionMode(fakeStorage({ [PERMISSION_MODE_KEY]: 'auto' }), guarded),
      'auto',
    )
    assert.equal(
      resolveDefaultPermissionMode(fakeStorage({ [PERMISSION_MODE_KEY]: 'bypass' }), guarded),
      'bypass',
    )
  }
})

test('an unreadable storage or a strange value asks first', () => {
  assert.equal(resolveDefaultPermissionMode(throwing, true), 'auto')
  assert.equal(
    resolveDefaultPermissionMode(fakeStorage({ [PERMISSION_MODE_KEY]: 'yolo' }), true),
    'auto',
  )
})

test('the notice shows once, only to someone who never picked, only with the check', () => {
  const storage = fakeStorage()

  assert.equal(takeApprovalNotice(storage, false), false)
  assert.equal(resolveDefaultPermissionMode(storage, true), 'auto')
  assert.equal(takeApprovalNotice(storage, true), true)
  assert.equal(takeApprovalNotice(storage, true), false)
  assert.deepEqual(storage.dump(), { [APPROVAL_NOTICE_KEY]: '1' })
  assert.equal(resolveDefaultPermissionMode(storage, true), 'bypass')
  assert.equal(takeApprovalNotice(fakeStorage({ [PERMISSION_MODE_KEY]: 'auto' }), true), false)
  assert.equal(takeApprovalNotice(throwing, true), false)
})

test('Settings saves where the composer reads and tells every listener', () => {
  const storage = fakeStorage()
  let heard = 0
  const stop = onDefaultPermissionModeSaved(() => heard++)

  saveDefaultPermissionMode(storage, 'auto')
  assert.deepEqual(storage.dump(), { 'nuphos.agentPermissionMode': 'auto' })
  assert.equal(resolveDefaultPermissionMode(storage, true), 'auto')
  stop()
  saveDefaultPermissionMode(storage, 'bypass')
  assert.equal(heard, 1)
  assert.equal(resolveDefaultPermissionMode(storage, false), 'bypass')
})
