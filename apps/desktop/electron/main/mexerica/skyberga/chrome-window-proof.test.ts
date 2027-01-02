import assert from 'node:assert/strict'
import test from 'node:test'

import { chromeWindowProof, proveChromePage } from './chrome-window-proof.ts'

const window = { pid: 5, started: 'start-time', windowId: 6, stepTab: 'native-tab' }
const page = {
  installation: 'profile',
  windowId: 3,
  tabId: 4,
  documentId: 'document',
  origin: 'https://example.test',
}
const tree = (marker: string, parent = 1) => ({
  pid: 5,
  window_id: 6,
  frontmost: true,
  nodes: [
    { index: 0, parent_index: null, role: 'AXWindow' },
    { index: 1, parent_index: 0, role: 'AXWebArea' },
    { index: 2, parent_index: 1, role: 'AXWebArea' },
    { index: 3, parent_index: parent, role: 'AXImage', label: marker },
  ],
})

test('one proof applies to one foreground window and its named document', () => {
  const proof = chromeWindowProof(window, page, () => 10)

  const confirmed = { ...page, marker: proof.marker }
  const snapshot = tree(proof.marker)

  assert.deepEqual(proof.certify(window, snapshot, confirmed), { ...page, native: window })
  assert.equal(proof.certify(window, snapshot, confirmed), null)
})

test('a lost or ambiguous proof never admits a window', () => {
  for (const sample of [
    { ...window, pid: 8 },
    { ...window, started: 'different' },
    { ...window, windowId: 9 },
    { ...window, stepTab: 'another-tab' },
  ]) {
    const proof = chromeWindowProof(window, page, () => 10)
    const snapshot = tree(proof.marker)
    const confirmed = { ...page, marker: proof.marker }

    assert.equal(proof.certify(sample, snapshot, confirmed), null)
    assert.equal(proof.certify(window, snapshot, confirmed), null)
  }
  const ambiguous = chromeWindowProof(window, page, () => 10)
  const missing = chromeWindowProof(window, page, () => 10)
  let now = 1
  const expired = chromeWindowProof(window, page, () => now)
  const duplicate = tree(ambiguous.marker)

  duplicate.nodes.push({ index: 4, parent_index: 1, role: 'AXImage', label: ambiguous.marker })

  now += 2000
  assert.equal(ambiguous.certify(window, duplicate, { ...page, marker: ambiguous.marker }), null)
  assert.equal(missing.certify(window, tree('Page'), { ...page, marker: missing.marker }), null)
  assert.equal(
    expired.certify(window, tree(expired.marker), { ...page, marker: expired.marker }),
    null,
  )
})

test('refuses partial readings, content outside the main page, and stale browser confirmations', () => {
  for (const change of [
    (marker: string) => ({ ...tree(marker), cut: true as const }),
    (marker: string) => ({ ...tree(marker), frontmost: false }),
    (marker: string) => ({ ...tree(marker), window_id: 17 }),
    (marker: string) => tree(marker, 0),
    (marker: string) => tree(marker, 2),
  ]) {
    const proof = chromeWindowProof(window, page, () => 10)

    assert.equal(
      proof.certify(window, change(proof.marker), { ...page, marker: proof.marker }),
      null,
    )
  }
  for (const fields of [
    null,
    { ...page, documentId: 'new-document' },
    { ...page, origin: 'https://other.test' },
    { ...page, tabId: 10 },
    { ...page, windowId: 22 },
    { ...page, installation: 'other' },
  ]) {
    const proof = chromeWindowProof(window, page, () => 10)

    assert.equal(
      proof.certify(window, tree(proof.marker), fields && { ...fields, marker: proof.marker }),
      null,
    )
  }
})

test('proof orders document confirmation between the native read and the final window check', async () => {
  const signals = new AbortController()
  const order: string[] = []
  let marker = ''
  const proof = await proveChromePage(
    page,
    {
      async front() {
        order.push('front')

        return window
      },
      async mark(value) {
        order.push('mark')
        marker = value

        return true
      },
      async read(expected) {
        order.push('read')
        assert.deepEqual(expected, window)

        return tree(marker)
      },
      async confirm(value) {
        order.push('confirm')

        return { ...page, marker: value }
      },
    },
    signals.signal,
  )

  assert.deepEqual(proof, { ...page, native: window })
  assert.deepEqual(order, ['front', 'mark', 'read', 'confirm', 'front'])
})

test('an interrupted read cannot reach confirmation even when a valid mark was placed', async () => {
  const signals = new AbortController()
  let confirmed = false
  const proof = await proveChromePage(
    page,
    {
      front: async () => window,
      mark: async () => true,
      async read() {
        signals.abort()

        return tree('Page')
      },
      async confirm(marker) {
        confirmed = true

        return { ...page, marker }
      },
    },
    signals.signal,
  )

  assert.equal(proof, null)
  assert.equal(confirmed, false)
})
