// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { Window } from 'happy-dom'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'

import { useBotPinDrag } from './useBotPinDrag.ts'

import type { Item } from './types'

test('a pinned Bot released on a Session goes to it and is not unpinned by the list', async () => {
  const dom = new Window()
  const original = ['window', 'document', 'HTMLElement', 'Node', 'IS_REACT_ACT_ENVIRONMENT'].map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Node: dom.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  }))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const bots: Item[] = [{ key: 'agent-session:a', label: 'a', enabled: true, bot: true }]
  const toggled: string[] = []
  const external: string[] = []

  function Fixture() {
    const drag = useBotPinDrag(
      bots,
      () => true,
      (bot) => toggled.push(bot.key),
      (bot, target) => external.push(`${bot.key} -> ${target.getAttribute('data-session-drop')}`),
    )

    return createElement(
      'div',
      { onPointerDownCapture: drag.onPointerDownCapture, onClickCapture: drag.onClickCapture },
      createElement(
        'div',
        { 'data-bot-pin-zone': true },
        createElement('button', { 'data-bot-pin-key': 'agent-session:a' }),
      ),
      createElement(
        'div',
        { 'data-bot-pin-list': true },
        createElement('div', { 'data-session-drop': 'x' }),
        createElement('div', { 'data-other': 'plain' }),
      ),
    )
  }
  const query = (selector: string) => dom.document.querySelector(selector)!
  const pointer = (target: ReturnType<typeof query> | Window, type: string, x: number) =>
    target.dispatchEvent(
      new dom.PointerEvent(type, {
        bubbles: true,
        button: 0,
        buttons: 1,
        clientX: x,
        clientY: 100,
      }),
    )
  const dragTo = async (selector: string) => {
    await act(() => pointer(query('[data-bot-pin-key]'), 'pointerdown', 100))
    dom.document.elementFromPoint = () => query(selector)
    await act(() => pointer(dom, 'pointermove', 110))
    assert.equal(
      query('[data-session-drop]').hasAttribute('data-session-over'),
      selector === '[data-session-drop]',
    )
    await act(() => pointer(dom, 'pointerup', 110))
    assert.equal(query('[data-session-drop]').hasAttribute('data-session-over'), false)
  }

  try {
    await act(() => root.render(createElement(Fixture)))
    await dragTo('[data-session-drop]')
    assert.deepEqual(external, ['agent-session:a -> x'])
    assert.deepEqual(toggled, [])
    await dragTo('[data-other]')
    assert.deepEqual(toggled, ['agent-session:a'], 'the rest of the list still unpins')
    assert.equal(external.length, 1)
  } finally {
    await act(() => root.unmount())
    await dom.happyDOM.close()
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})
