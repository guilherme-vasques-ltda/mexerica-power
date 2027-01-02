import assert from 'node:assert/strict'
import test from 'node:test'

import { chromeWindowProof } from './chrome-window-proof.ts'

const window = { pid: 5, started: 'start-time', windowId: 6, stepTab: 'native-tab' }
const page = {
  installation: 'profile',
  windowId: 3,
  tabId: 4,
  documentId: 'document',
  origin: 'https://example.test',
}

test('one proof applies to one foreground window and its named document', () => {
  const proof = chromeWindowProof(window, page, () => 10)

  assert.deepEqual(proof.certify(window, ['Page', proof.marker]), { ...page, native: window })
  assert.equal(proof.certify(window, [proof.marker]), null)
})

test('a lost or ambiguous proof never admits a window', () => {
  for (const sample of [
    { ...window, pid: 8 },
    { ...window, started: 'different' },
    { ...window, windowId: 9 },
    { ...window, stepTab: 'another-tab' },
  ]) {
    const proof = chromeWindowProof(window, page, () => 10)

    assert.equal(proof.certify(sample, [proof.marker]), null)
    assert.equal(proof.certify(window, [proof.marker]), null)
  }
  const ambiguous = chromeWindowProof(window, page, () => 10)
  const missing = chromeWindowProof(window, page, () => 10)
  let now = 1
  const expired = chromeWindowProof(window, page, () => now)

  now += 2000
  assert.equal(ambiguous.certify(window, [ambiguous.marker, ambiguous.marker]), null)
  assert.equal(missing.certify(window, ['Page']), null)
  assert.equal(expired.certify(window, [expired.marker]), null)
})
