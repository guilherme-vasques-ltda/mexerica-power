// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { windowsOpened, withColdFocus } from './windows-open.ts'

import type { Surface } from './safety-gate.ts'

const edge = {
  appPid: 10,
  appName: 'Microsoft Edge',
  bundleId: 'msedge',
  identity: 'edge:10:20',
  windowId: 20,
  windowTitle: 'Example',
  category: 'ordinary',
  focused: true,
  pages: ['https://example.test/'],
} satisfies Surface & { focused: boolean }

test('waits for the requested origin on the new, admitted foreground Edge window', async () => {
  const seen = [
    { ...edge, focused: false },
    { ...edge, pages: ['https://other.test/'] },
    { ...edge, pages: ['https://example.test/', 'https://other.test/'] },
    edge,
  ]
  let admissions = 0

  assert.equal(
    await windowsOpened(
      'https://example.test/news',
      { ...edge, appPid: 1, windowId: 2, identity: 'previous:1:2' },
      new AbortController().signal,
      async () => seen.shift() ?? null,
      () => {
        admissions++

        return { kind: 'allowed', surface: edge }
      },
    ),
    true,
  )
  assert.equal(admissions, 1)
  assert.equal(seen.length, 0)
})

test('the same origin is not enough when the gate sees another window', async () => {
  const pending = new AbortController()

  assert.equal(
    await windowsOpened(
      'https://example.test/news',
      null,
      pending.signal,
      async () => edge,
      () => {
        pending.abort()

        return { kind: 'allowed', surface: { ...edge, windowId: 21 } }
      },
    ),
    false,
  )
})

test('confirmation stops the focus helper rather than waiting for its deadline', async () => {
  let stopped = false
  const status = await withColdFocus(
    new AbortController().signal,
    (signal) =>
      new Promise((resolve) => {
        signal.addEventListener(
          'abort',
          () => {
            stopped = true
            resolve()
          },
          { once: true },
        )
      }),
    async () => true,
  )

  assert.equal(status, 'done')
  assert.equal(stopped, true)
})
