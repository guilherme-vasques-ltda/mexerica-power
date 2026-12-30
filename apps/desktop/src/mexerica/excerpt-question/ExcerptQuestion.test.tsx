// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

test('a temporary question can be cancelled and retried before explicitly adding the answer', async () => {
  const dom = new Window()

  for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    HTMLElement: dom.HTMLElement,
    HTMLTextAreaElement: dom.HTMLTextAreaElement,
    Element: dom.Element,
    Node: dom.Node,
    ResizeObserver: dom.ResizeObserver,
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    getComputedStyle: dom.getComputedStyle.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }))
    Object.defineProperty(globalThis, key, { configurable: true, value })

  const sent: string[] = []
  const stopped: string[] = []
  const pending: ((answer: { text: string }) => void)[] = []
  const draft = ['A note to myself']

  Object.assign(dom, {
    api: {
      mexericaAskExcerpt: (id: string, request: { excerpt: string; question: string }) => {
        assert.equal(request.excerpt, 'Wait 30 days')
        assert.equal(request.question, 'When?')
        sent.push(id)

        return new Promise<{ text: string }>((resolve) => pending.push(resolve))
      },
      mexericaCancelExcerpt: async (id: string) => {
        stopped.push(id)
      },
    },
  })
  const { setStorageAccount } = await import('../../app/accountStorage')
  const { ExcerptQuestion } = await import('./ExcerptQuestion')
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  try {
    setStorageAccount('viewer@server')
    await act(() => {
      root.render(
        createElement(ExcerptQuestion, {
          teamId: 'team',
          sessionId: 'first',
          title: 'Test Agent',
          excerpt: { authorName: 'Test Agent', text: 'Wait 30 days', messageId: 'notice' },
          onClose: () => root.render(null),
          onInsert: (text) => draft.push(text),
        }),
      )
    })
    const field = dom.document.querySelector('textarea')!
    const buttons = () => [...dom.document.querySelectorAll('button')]
    const click = (label: string) =>
      act(() =>
        buttons()
          .find((button) => button.textContent === label)!
          .click(),
      )

    await act(() => {
      const set = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')!.set!

      set.call(field, 'When?')
      field.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
    const submit = () =>
      act(() =>
        field.form!.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true })),
      )

    await submit()
    await click('Cancel')
    assert.deepEqual(stopped, [sent[0]])
    assert.equal(sent.length, 1, 'cancelling does not submit the form again')
    assert.equal(dom.document.activeElement, field)
    assert.equal(field.value, 'When?')
    await submit()
    await act(() => pending[0]({ text: 'Stale answer' }))
    assert.doesNotMatch(dom.document.body.textContent ?? '', /Stale answer/)
    setStorageAccount('viewer@another-server')
    await act(() => pending[1]({ text: 'Wrong account' }))
    assert.doesNotMatch(dom.document.body.textContent ?? '', /Wrong account/)

    setStorageAccount('viewer@server')
    await submit()
    await act(() => pending[2]({ text: 'After 30 days' }))
    assert.deepEqual(draft, ['A note to myself'])
    await click('Add to draft')
    assert.deepEqual(draft, ['A note to myself', 'After 30 days'])
  } finally {
    await act(() => root.unmount())
    setStorageAccount(null)
    await dom.happyDOM.close()
  }
})
