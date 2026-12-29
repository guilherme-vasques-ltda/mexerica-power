import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
  localStorage: { getItem: () => 'pt-BR', setItem: () => {} },
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const { createRoot } = await import('react-dom/client')
const { TurnGuardNotice } = await import('./TurnGuardNotice')
const { handleTurnGuardFrame, resetTurnGuardsForTest } = await import('./turnGuards')

function render(streamId: string | null) {
  const host = document.createElement('div')
  const root = createRoot(host as unknown as Element)

  act(() => {
    root.render(createElement(TurnGuardNotice, { streamId }))
  })

  return { host, unmount: () => act(() => root.unmount()) }
}

test('shows nothing until the server reports a guard', () => {
  resetTurnGuardsForTest()
  const view = render('stream-1')

  assert.equal(view.host.textContent, '')
  view.unmount()
})

test('shows the repeat count in the app language and updates it live', () => {
  resetTurnGuardsForTest()
  const view = render('stream-1')

  act(() => {
    handleTurnGuardFrame('stream-1', {
      type: 'atlas-turn-guard',
      guard: 'repeat',
      toolCallId: 'c',
      count: 3,
    })
  })
  assert.equal(view.host.textContent, 'O Agente repetiu esta ação 3×')
  act(() => {
    handleTurnGuardFrame('stream-1', {
      type: 'atlas-turn-guard',
      guard: 'repeat',
      toolCallId: 'f',
      count: 6,
    })
  })
  assert.equal(view.host.textContent, 'O Agente repetiu esta ação 6×')
  view.unmount()
})

test('shows how long a tool has been quiet and hides it once it reports again', async () => {
  resetTurnGuardsForTest()
  const view = render('stream-2')

  await act(async () => {
    handleTurnGuardFrame('stream-2', {
      type: 'atlas-turn-guard',
      guard: 'quiet',
      quiet: true,
      since: Date.now() - 8 * 60_000,
    })
    await new Promise((resolve) => setTimeout(resolve, 5))
  })
  assert.match(view.host.textContent ?? '', /há 8 min/)
  act(() => {
    handleTurnGuardFrame('stream-2', {
      type: 'atlas-turn-guard',
      guard: 'quiet',
      quiet: false,
      since: Date.now(),
    })
  })
  assert.equal(view.host.textContent, '')
  view.unmount()
})

test("another turn's stream does not show this one's notice", () => {
  resetTurnGuardsForTest()
  handleTurnGuardFrame('old', {
    type: 'atlas-turn-guard',
    guard: 'repeat',
    toolCallId: 'c',
    count: 3,
  })
  const view = render('new')

  assert.equal(view.host.textContent, '')
  view.unmount()
})

test('announces a single checklist reminder in the app language', () => {
  resetTurnGuardsForTest()
  const view = render('organize')

  act(() => {
    const frame = { type: 'atlas-turn-guard', guard: 'organize-steps' }

    handleTurnGuardFrame('organize', frame)
    handleTurnGuardFrame('organize', frame)
  })
  assert.equal(
    view.host.querySelector('[role="status"]')?.textContent,
    'Uma lista pode ajudar a organizar os próximos passos.',
  )
  view.unmount()
})
