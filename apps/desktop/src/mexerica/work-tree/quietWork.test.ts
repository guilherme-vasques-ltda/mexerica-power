import assert from 'node:assert/strict'
import { test } from 'node:test'

import { acceptRuntimeSnapshot } from '../../lib/runtimeExecution.ts'

import { quietText } from './quietWork.ts'

const START = Date.UTC(2027, 0, 1, 12)
const at = new Date(START).toISOString()

test('running work is quiet only after ten minutes with nothing new', () => {
  assert.equal(quietText(at, START + 9 * 60_000), undefined)
  assert.equal(quietText(at, START + 12 * 60_000), 'No news for 12 min')
  assert.equal(quietText(undefined, START + 60 * 60_000), undefined)
})

test('the open conversation reading the same state keeps when it changed', () => {
  const listed = { state: 'active', epoch: 'one', revision: 4, changedAt: at } as const
  const same = { state: 'active', epoch: 'one', revision: 4 } as const

  assert.equal(acceptRuntimeSnapshot(listed, same).changedAt, at)
  assert.equal(acceptRuntimeSnapshot(listed, { ...same, revision: 5 }).changedAt, undefined)
})
