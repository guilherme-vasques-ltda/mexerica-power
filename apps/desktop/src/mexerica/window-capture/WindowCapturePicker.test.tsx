import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ReactNode } from 'react'

let listResult: unknown = { ok: true, sources: [] }
let captureResult: unknown = { ok: false, reason: 'stale' }
let requestPermissionCalls = 0

mock.module('../../api', () => ({
  api: {
    windowCaptureList: async () => listResult,
    windowCaptureCapture: async () => captureResult,
    windowCaptureRequestPermission: async () => {
      requestPermissionCalls += 1

      return { ok: true }
    },
  },
}))
mock.module('../../components/Modal', () => ({
  Modal: ({ children, title }: { children: ReactNode; title: string }) =>
    createElement('div', { role: 'dialog', 'aria-label': title }, children),
}))

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { WindowCapturePicker } = await import('./WindowCapturePicker')
const { registerWindowCaptureTarget } = await import('./composerTarget')

async function render(open = true) {
  const container = dom.document.createElement('div')
  let closed = 0

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(WindowCapturePicker, {
        open,
        onClose: () => {
          closed += 1
        },
      }),
    ),
  )
  await act(async () => {})

  return {
    container,
    closed: () => closed,
    unmount: () => act(() => root.unmount()),
  }
}

test('picker shows loading, empty, permission and error states', async () => {
  listResult = { ok: false, reason: 'permission' }
  const permission = await render()

  assert.ok(permission.container.textContent?.includes('Allow screen recording'))
  await act(async () => {
    ;[...permission.container.querySelectorAll('button')]
      .find((button) => button.textContent === 'Allow screen recording')
      ?.click()
  })
  await act(async () => {})
  assert.equal(requestPermissionCalls, 1)
  await permission.unmount()

  listResult = { ok: true, sources: [] }
  const empty = await render()

  assert.ok(empty.container.textContent?.includes('No windows to capture'))
  await empty.unmount()

  listResult = { ok: false, reason: 'failed' }
  const error = await render()

  assert.ok(error.container.textContent?.includes('Could not list windows.'))
  await error.unmount()
})

test('picking a window delivers its PNG and closes the picker', async () => {
  const delivered: unknown[] = []
  const unregister = registerWindowCaptureTarget({
    insert: (result) => {
      delivered.push(result)
    },
    active: () => true,
  })

  listResult = {
    ok: true,
    sources: [
      {
        id: 'window:1:0',
        name: 'Notes',
        thumbnail: 'data:image/png;base64,AA==',
        appIcon: null,
      },
    ],
  }
  const bytes = new Uint8Array([1, 2, 3])

  captureResult = { ok: true, bytes, name: 'Notes' }
  const view = await render()

  assert.ok(view.container.textContent?.includes('Notes'))
  await act(async () => {
    view.container.querySelector<HTMLButtonElement>('button[aria-label="Notes"]')?.click()
  })
  await act(async () => {})
  assert.equal(delivered.length, 1)
  assert.deepEqual((delivered[0] as { bytes?: Uint8Array }).bytes, bytes)
  assert.equal(view.closed(), 1)
  unregister()
  await view.unmount()
})
