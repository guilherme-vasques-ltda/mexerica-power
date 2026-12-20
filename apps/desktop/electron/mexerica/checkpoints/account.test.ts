import assert from 'node:assert/strict'
import { test } from 'node:test'

import { ownerRef } from '../project-folders-core.ts'

import { followCheckpointAccounts } from './account.ts'

import type { AccountContext } from '../../auth-session.ts'

const ctx = (userId: string | null, epoch = 1): AccountContext => ({
  epoch,
  api: 'https://api.example.test',
  token: userId ? `token-${userId}` : null,
  userId,
  signal: new AbortController().signal,
})

test('leaving an account ends its rounds and erases its copies; start erases the others', () => {
  let listener: ((next: AccountContext, prev: AccountContext) => void) | undefined
  const log: string[] = []

  followCheckpointAccounts(
    {
      subscribe: (fn) => {
        listener = fn

        return () => {}
      },
      settled: () => true,
      context: () => ctx('u1'),
    },
    {
      cancel: () => void log.push('cancel'),
      erase: (owner) => Promise.resolve(void log.push(`erase ${owner}`)),
      eraseOthers: (keep) => Promise.resolve(void log.push(`others ${String(keep)}`)),
      arrive: (owner) => void log.push(`arrive ${owner}`),
    },
  )
  const u1 = ownerRef('https://api.example.test', 'u1')

  assert.deepEqual(log, [`others ${u1}`])
  listener?.(ctx('u1', 2), ctx('u1', 1))
  assert.deepEqual(log, [`others ${u1}`])
  listener?.(ctx(null, 3), ctx('u1', 2))
  assert.deepEqual(log, [`others ${u1}`, 'cancel', `erase ${u1}`])
  listener?.(ctx('u1', 4), ctx(null, 3))
  assert.deepEqual(log, [`others ${u1}`, 'cancel', `erase ${u1}`, `arrive ${u1}`])
})
