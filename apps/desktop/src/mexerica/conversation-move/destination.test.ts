import assert from 'node:assert/strict'
import test from 'node:test'

import { destinationNotice, destinationRefusal } from './destination.ts'

const base = { computer: null, losing: [], canGrant: false }
const target = { label: 'Torre' }

test('a destination above its RAM limit refuses the move and says why', () => {
  const refusal = destinationRefusal(target, {
    ...base,
    memory: { percent: 93, limit: 90, blocked: true },
  })

  assert.match(refusal ?? '', /Torre/)
  assert.match(refusal ?? '', /93%/)
  assert.match(refusal ?? '', /90%/)
})

test('below the limit, or from an older server, the move goes on', () => {
  assert.equal(
    destinationRefusal(target, { ...base, memory: { percent: 50, limit: 90, blocked: false } }),
    undefined,
  )
  assert.equal(destinationRefusal(target, base), undefined)
  assert.equal(destinationRefusal(target, null), undefined)
})

test('a missing or unconfirmed folder is said before confirming', () => {
  const path = '/Users/dev/project'

  assert.match(
    destinationNotice(target, { ...base, folder: { path, status: 'missing' } }) ?? '',
    /\/Users\/dev\/project/,
  )
  assert.match(
    destinationNotice(target, { ...base, folder: { path, status: 'unknown' } }) ?? '',
    /Torre/,
  )
  assert.equal(destinationNotice(target, { ...base, folder: { path, status: 'found' } }), undefined)
  assert.equal(destinationNotice(target, { ...base, folder: { path, status: 'same' } }), undefined)
  assert.equal(destinationNotice(target, base), undefined)
})
