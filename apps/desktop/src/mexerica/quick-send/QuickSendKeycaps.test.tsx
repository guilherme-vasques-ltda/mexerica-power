// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

const dom = new Window({ url: 'https://quick-send.test/' })
const globals: Record<string, unknown> = {
  window: dom,
  Event: dom.Event,
  MouseEvent: dom.MouseEvent,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) globals[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(globals))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { QuickSendKeycaps } = await import('./QuickSendKeycaps.tsx')

function render(node: Parameters<ReturnType<typeof createRoot>['render']>[0]) {
  const host = document.createElement('div')

  document.body.appendChild(host)
  const root = createRoot(host)

  act(() => {
    root.render(node)
  })

  return {
    host,
    cleanup: () => {
      act(() => root.unmount())
      host.remove()
    },
  }
}

test('QuickSendKeycaps hides when empty or sendDisabled', () => {
  const empty = render(
    <QuickSendKeycaps
      canSendNow
      hasNextPending
      sendDisabled={false}
      hasPayload={false}
      onSendNow={() => {}}
      onSendAndNext={() => {}}
    />,
  )

  assert.equal(empty.host.querySelectorAll('button').length, 0)
  empty.cleanup()

  const disabled = render(
    <QuickSendKeycaps
      canSendNow
      hasNextPending
      sendDisabled
      hasPayload
      onSendNow={() => {}}
      onSendAndNext={() => {}}
    />,
  )

  assert.equal(disabled.host.querySelectorAll('button').length, 0)
  disabled.cleanup()
})

test('QuickSendKeycaps renders available keycaps and triggers click handlers', () => {
  let sentNow = 0
  let sentAndNext = 0
  const view = render(
    <QuickSendKeycaps
      canSendNow
      hasNextPending
      sendDisabled={false}
      hasPayload
      onSendNow={() => {
        sentNow += 1
      }}
      onSendAndNext={() => {
        sentAndNext += 1
      }}
    />,
  )

  const buttons = [...view.host.querySelectorAll('button')]

  assert.equal(buttons.length, 2)
  assert.equal(buttons[0]?.getAttribute('aria-label'), 'Send now')
  assert.equal(buttons[1]?.getAttribute('aria-label'), 'Send and go to next pending')

  act(() => {
    buttons[0]?.click()
    buttons[1]?.click()
  })

  assert.equal(sentNow, 1)
  assert.equal(sentAndNext, 1)
  view.cleanup()
})

test('QuickSendKeycaps renders only Send and next when idle', () => {
  const view = render(
    <QuickSendKeycaps
      canSendNow={false}
      hasNextPending
      sendDisabled={false}
      hasPayload
      onSendNow={() => {}}
      onSendAndNext={() => {}}
    />,
  )

  const buttons = [...view.host.querySelectorAll('button')]

  assert.equal(buttons.length, 1)
  assert.equal(buttons[0]?.getAttribute('aria-label'), 'Send and go to next pending')
  view.cleanup()
})
