import assert from 'node:assert/strict'
import { test } from 'node:test'

import { matchingProposals, proposalPair } from './proposals.ts'

const a = { version: 2, fileId: 'two', sha256: 'a', canComment: true }
const b = { version: 4, fileId: 'four', sha256: 'b', canComment: true }
const c = { version: 5, fileId: 'five', sha256: 'c', canComment: true }
const output = { drive: { version: 4, fileId: 'four', proposal: { version: 2, fileId: 'two' } } }

test('use the explicit nonconsecutive pair as newer revisions arrive', () => {
  const pair = proposalPair({ structuredContent: output })

  assert.ok(pair)
  assert.deepEqual(matchingProposals([a, b, c], pair), [a, b])
  assert.equal(proposalPair({ drive: b }), null)
  assert.equal(proposalPair({ drive: { ...b, proposal: b } }), null)
})

test('the pair fails closed when a file changes, expires, or loses permission', () => {
  const pair = proposalPair(output)!

  assert.equal(matchingProposals([b, c], pair), null)
  assert.equal(matchingProposals([a, { ...b, fileId: c.fileId }, c], pair), null)
  assert.equal(matchingProposals([a, { ...b, canComment: false }, c], pair), null)
})
