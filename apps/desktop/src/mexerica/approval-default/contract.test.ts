import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  BOT_CAPABILITIES_PATH,
  catastropheGuardOffered,
  readCatastropheGuard,
} from '../../../shared/mexerica/approval-default.ts'

import { APPROVAL_NOTICE_KEY, resolveDefaultPermissionMode } from './mode.ts'

// Never picked, and the one-time notice is on record.
const empty = {
  getItem: (key: string) => (key === APPROVAL_NOTICE_KEY ? '1' : null),
  setItem: () => undefined,
}
const server = (answer: () => Promise<unknown>) => {
  const asked: string[] = []

  return {
    asked,
    read: (path: string) => {
      asked.push(path)

      return answer()
    },
  }
}

test('a server that announces the check starts new conversations in automatic approval', async () => {
  const newer = server(async () => ({ roleAvatars: true, catastropheGuard: 1 }))
  const guarded = await readCatastropheGuard(newer.read)

  assert.deepEqual(newer.asked, [BOT_CAPABILITIES_PATH])
  assert.equal(guarded, true)
  assert.equal(resolveDefaultPermissionMode(empty, guarded), 'bypass')
})

test('an older server keeps asking first: no field, no route, or a failed read', async () => {
  for (const answer of [
    async () => ({ roleAvatars: true }),
    async () => {
      throw new Error('404')
    },
    async () => null,
    async () => ({ catastropheGuard: true }),
    async () => ({ catastropheGuard: 2 }),
  ]) {
    const guarded = await readCatastropheGuard(server(answer).read)

    assert.equal(guarded, false)
    assert.equal(resolveDefaultPermissionMode(empty, guarded), 'auto')
  }
})

test('only the number 1 counts', () => {
  assert.equal(catastropheGuardOffered({ catastropheGuard: 1 }), true)
  assert.equal(catastropheGuardOffered([]), false)
  assert.equal(catastropheGuardOffered('catastropheGuard'), false)
})
