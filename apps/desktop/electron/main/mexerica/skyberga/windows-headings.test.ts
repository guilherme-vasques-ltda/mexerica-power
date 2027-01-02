// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createDriverWindowObserver } from './driver-window.ts'
import { pageHeadings } from './windows-headings.ts'

const page = { site: 'https://example.test', stepTab: 'win32-edge:element:address' }
const reading = {
  origin: `${page.site}/`,
  stepTab: page.stepTab,
  title: 'Messages',
  recipient: 'Ana',
  element_index: 4,
}
const front = {
  ...page,
  startTime: '1:2',
  bundleId: 'msedge',
  appName: 'Microsoft Edge',
  windowTitle: 'Messages',
  frontmost: true,
  displayId: '1',
  scale: 1,
  surfaceIdentity: 'edge:31:12',
  windowFrame: { x: 0, y: 0, width: 800, height: 600 },
}
const document = {
  pid: 31,
  window_id: 12,
  snapshot_id: 'fresh',
  elements: [],
  total_element_count: 0,
}
const intent = {
  target: { appPid: 31, windowId: 12 },
  grant: { mode: 'act', sessionId: 'test' },
  readFields: true,
} as Parameters<ReturnType<typeof createDriverWindowObserver>>[0]

test('accepts heading evidence only from the same native page, without an action index', () => {
  assert.deepEqual(pageHeadings(reading, page), { title: 'Messages', recipient: 'Ana' })
  assert.equal(pageHeadings({ ...reading, origin: 'https://other.test/' }, page), null)
  assert.equal(pageHeadings({ ...reading, stepTab: 'win32-edge:element:other' }, page), null)
  assert.equal(pageHeadings(reading, { ...page, stepTab: undefined }), null)
})

test('a title alone cannot identify a recipient', () => {
  assert.deepEqual(pageHeadings({ ...reading, recipient: undefined }, page), { title: 'Messages' })
  assert.deepEqual(pageHeadings({ ...reading, recipient: ['Ana', 'Bia'] }, page), {
    title: 'Messages',
  })
})

test('does not use a heading after switching to a tab at the same address', async () => {
  let stepTab = page.stepTab
  const read = createDriverWindowObserver(
    async () => document,
    () => ({ ...front, stepTab }),
    undefined,
    async () => {
      stepTab = 'win32-edge:other-element:address'

      return { title: 'Messages', recipient: 'Ana' }
    },
  )

  assert.equal(await read(intent, new AbortController().signal), null)
})

test('a cut document cannot supply a recipient even if the heading reader would name one', async () => {
  let calls = 0
  const read = createDriverWindowObserver(
    async () => ({ ...document, truncated: true }),
    () => front,
    undefined,
    async () => {
      calls++

      return { title: 'Messages', recipient: 'Ana' }
    },
  )
  const state = await read(intent, new AbortController().signal)

  assert.equal(state?.cut, 'start')
  assert.equal(state?.windowsHeadings, undefined)
  assert.equal(calls, 0)
})

test('a geometry-only read does not wait for native headings', async () => {
  let calls = 0
  const read = createDriverWindowObserver(
    async () => document,
    () => front,
    undefined,
    async () => {
      calls++

      return { title: 'Messages', recipient: 'Ana' }
    },
  )
  const state = await read(
    { target: intent.target, grant: intent.grant },
    new AbortController().signal,
  )

  assert.ok(state)
  assert.equal(state.windowsHeadings, undefined)
  assert.equal(calls, 0)
})
