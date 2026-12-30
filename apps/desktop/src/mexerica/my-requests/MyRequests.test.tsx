// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { Message } from '../../components/agent/panel/model'

test('searches and previews the complete request, then inserts just its text in the current draft', async () => {
  const dom = new Window()
  const globals = {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    CSS: dom.CSS,
    ResizeObserver: dom.ResizeObserver,
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    getComputedStyle: dom.getComputedStyle.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const previous = Object.keys(globals).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  try {
    for (const [key, value] of Object.entries(globals))
      Object.defineProperty(globalThis, key, { configurable: true, value })
    await searchAndReuse(dom)
  } finally {
    try {
      await dom.happyDOM.close()
    } finally {
      for (const [key, descriptor] of previous) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor)
        else Reflect.deleteProperty(globalThis, key)
      }
    }
  }
})

async function searchAndReuse(dom: Window) {
  const { createRoot } = await import('react-dom/client')
  const { MyRequests } = await import('./MyRequests')
  const { VisualizePromptContext } =
    await import('../../components/agent/visualize/visualizePromptContext')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const oldText = `Faça uma revisão.\n\n${'Veja os comentários anteriores. '.repeat(22)}Confira o total.`
  const messages: Message[] = [
    { id: 'request', role: 'user', parts: [{ type: 'text', text: oldText }] },
    { id: 'other', role: 'user', parts: [{ type: 'text', text: 'Organize as fotos' }] },
  ]
  const inserted: string[][] = []
  const button = (label: string) =>
    [...dom.document.querySelectorAll('button')].find(
      (el) => el.textContent?.trim() === label || el.getAttribute('aria-label') === label,
    )
  const click = async (label: string) => {
    const target = button(label)

    assert.ok(target, label)
    await act(() => target.click())
  }

  try {
    await act(() => {
      root.render(
        <VisualizePromptContext.Provider
          value={{
            send: () => assert.fail('The request must never be sent automatically'),
            insert: (...args) => inserted.push(args.map(String)),
          }}
        >
          <MyRequests messages={messages} jumpTo={() => assert.fail('Preview must not jump')} />
        </VisualizePromptContext.Provider>,
      )
    })
    await click('My requests')
    const search = dom.document.querySelector('input[type="search"]')

    assert.ok(search)
    await act(() => {
      Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set?.call(
        search,
        'revisao',
      )
      search.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
    assert.equal(dom.document.querySelectorAll('li').length, 1)
    await click('Preview')
    assert.equal(dom.document.querySelector('[aria-label="Preview"]')?.textContent, oldText)
    assert.deepEqual(inserted, [])
    await click('Back')
    assert.equal(
      dom.document.querySelector('input[type="search"]')?.getAttribute('value'),
      'revisao',
    )
    await click('Preview')
    await click('Add to draft')
    assert.deepEqual(inserted, [[oldText]])
  } finally {
    await act(() => root.unmount())
  }
}
