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
const { hasOpenDecisionCard, handleQuickSendKeyDown } = await import('./shortcuts.ts')
const { setComposerSendKeyMode } = await import('../composer-send/preference.ts')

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

test('changing to multiline removes the Send now keycap without removing Send and next', () => {
  const view = render(
    <QuickSendKeycaps
      canSendNow
      hasNextPending
      sendDisabled={false}
      hasPayload
      onSendNow={() => {}}
      onSendAndNext={() => {}}
    />,
  )

  try {
    assert.ok(view.host.querySelector('[aria-label="Send now"]'))
    act(() => setComposerSendKeyMode('enter-for-newline'))
    assert.equal(view.host.querySelector('[aria-label="Send now"]'), null)
    assert.ok(view.host.querySelector('[aria-label="Send and go to next pending"]'))
  } finally {
    view.cleanup()
    setComposerSendKeyMode('enter-to-send')
  }
})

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

test('hasOpenDecisionCard scopes to visible cards in the same composer pane', () => {
  const paneA = document.createElement('div')
  const cardA = document.createElement('div')
  const editorA = document.createElement('div')

  cardA.setAttribute('data-decision-card', '')
  editorA.setAttribute('aria-label', 'Message')
  paneA.append(cardA, editorA)

  const paneB = document.createElement('div')
  const editorB = document.createElement('div')

  editorB.setAttribute('aria-label', 'Message')
  paneB.append(editorB)

  document.body.append(paneA, paneB)
  try {
    assert.equal(hasOpenDecisionCard(editorA), true)
    assert.equal(hasOpenDecisionCard(editorB), false)

    // Hidden card in the same pane does not block.
    Object.defineProperty(cardA, 'checkVisibility', { configurable: true, value: () => false })
    assert.equal(hasOpenDecisionCard(editorA), false)
  } finally {
    paneA.remove()
    paneB.remove()
  }
})

test('handleQuickSendKeyDown consumes mod+enter on open card without sending, while allowing mod+alt+enter', () => {
  const pane = document.createElement('div')
  const card = document.createElement('div')
  const editor = document.createElement('div')

  card.setAttribute('data-decision-card', '')
  editor.setAttribute('aria-label', 'Message')
  pane.append(card, editor)
  document.body.append(pane)

  try {
    let sentNow = 0
    let sentAndNext = 0
    let prevented = false
    const makeEvent = (altKey: boolean) =>
      ({
        key: 'Enter',
        metaKey: true,
        ctrlKey: false,
        altKey,
        shiftKey: false,
        defaultPrevented: false,
        currentTarget: editor,
        nativeEvent: { isComposing: false, keyCode: 13 },
        preventDefault: () => {
          prevented = true
        },
      }) as unknown as Parameters<typeof handleQuickSendKeyDown>[0]

    const opts = {
      mac: true,
      hasPayload: true,
      canSendNow: true,
      hasNextPending: true,
      onSendNow: () => {
        sentNow += 1
      },
      onSendAndNext: () => {
        sentAndNext += 1
      },
    }

    // mod+enter is consumed (no fall-through to plain Enter) and does NOT steer.
    assert.equal(handleQuickSendKeyDown(makeEvent(false), opts), true)
    assert.equal(prevented, true)
    assert.equal(sentNow, 0)

    // mod+alt+enter still works even with an open decision card.
    prevented = false
    assert.equal(handleQuickSendKeyDown(makeEvent(true), opts), true)
    assert.equal(prevented, true)
    assert.equal(sentAndNext, 1)
  } finally {
    pane.remove()
  }
})
