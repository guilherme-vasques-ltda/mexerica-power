// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, Fragment } from 'react'

import type {
  ExcerptAnswer,
  ExcerptQuestion as ExcerptRequest,
} from '../../../shared/mexerica/chat-summary'

test('a temporary question can be cancelled and retried before explicitly adding the answer', async () => {
  const dom = new Window({ width: 375, height: 640 })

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
  const requests: ExcerptRequest[] = []
  const stopped: string[] = []
  const pending: ((answer: ExcerptAnswer) => void)[] = []
  const draft = ['A note to myself']

  Object.assign(dom, {
    api: {
      mexericaAskExcerpt: (id: string, request: ExcerptRequest) => {
        assert.equal(request.excerpt, 'Wait 30 days')
        requests.push(request)
        sent.push(id)

        return new Promise<ExcerptAnswer>((resolve) => pending.push(resolve))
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
    await act(async () => {
      root.render(
        createElement(
          Fragment,
          null,
          createElement(ExcerptQuestion, {
            teamId: 'team',
            sessionId: 'first',
            title: 'Test Agent',
            excerpt: { authorName: 'Test Agent', text: 'Wait 30 days', messageId: 'notice' },
            onClose: () => root.render(null),
            onInsert: (text) => draft.push(text),
          }),
          createElement('textarea', { 'aria-label': 'Message' }),
        ),
      )
    })
    const field = dom.document.querySelector('aside textarea')
    const composer = dom.document.querySelector('textarea[aria-label="Message"]')
    const card = dom.document.querySelector('aside')

    assert.ok(field?.form)
    assert.ok(composer)
    assert.equal(dom.document.querySelector('[role="dialog"]'), null)
    const form = field.form
    const buttons = () => [...dom.document.querySelectorAll('button')]
    const click = (label: string) =>
      act(async () => {
        const button = buttons().find(
          (item) => item.textContent === label || item.getAttribute('aria-label') === label,
        )

        assert.ok(button, label)
        button.click()
      })

    const type = (value: string) =>
      act(async () => {
        const set = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set

        assert.ok(set)
        set.call(field, value)
        field.dispatchEvent(new dom.Event('input', { bubbles: true }))
      })

    await type('When?')
    const submit = () =>
      act(async () =>
        form.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true })),
      )

    await submit()
    await click('Cancel')
    assert.deepEqual(stopped, [sent[0]])
    assert.equal(sent.length, 1, 'cancelling does not submit the form again')
    assert.equal(dom.document.activeElement, field)
    assert.equal(field.value, 'When?')
    await submit()
    await act(async () => pending[0]({ text: 'Stale answer' }))
    assert.doesNotMatch(dom.document.body.textContent ?? '', /Stale answer/)
    setStorageAccount('viewer@another-server')
    await act(async () => pending[1]({ text: 'Wrong account' }))
    assert.doesNotMatch(dom.document.body.textContent ?? '', /Wrong account/)

    setStorageAccount('viewer@server')
    await submit()
    assert.equal(requests[2]?.question, 'When?')
    assert.equal(requests[2]?.previous, undefined)
    await click('Collapse')
    assert.equal(form.hidden, true)
    assert.equal(stopped.includes(sent[2]!), false)
    assert.ok(card?.querySelector('[aria-label="Reopen"][aria-expanded="false"]'))
    await act(async () => composer.focus())
    assert.equal(dom.document.activeElement, composer)
    await act(async () => pending[2]({ text: 'After 30 days', revision: 42 }))
    assert.equal(dom.document.activeElement, composer)
    await click('Reopen')
    assert.equal(form.hidden, false)
    assert.match(dom.document.body.textContent ?? '', /After 30 days/)
    assert.equal(field.value, '')
    assert.match(dom.document.body.textContent ?? '', /Each question may use your balance/)
    await type('Does this include weekends?')
    await submit()
    assert.equal(requests[3]?.question, 'Does this include weekends?')
    assert.deepEqual(requests[3]?.previous, {
      revision: 42,
      question: 'When?',
      answer: 'After 30 days',
    })
    await click('Cancel')
    assert.equal(field.value, 'Does this include weekends?')
    assert.match(dom.document.body.textContent ?? '', /After 30 days/)
    await submit()
    await act(async () => pending[3]({ text: 'Cancelled continuation' }))
    assert.doesNotMatch(dom.document.body.textContent ?? '', /Cancelled continuation/)
    // A response from a server without continuation support still inserts normally.
    await act(async () => pending[4]({ text: 'The excerpt does not specify.' }))
    assert.equal(dom.document.querySelector('aside textarea'), null)
    assert.deepEqual(draft, ['A note to myself'])
    await click('Add to draft')
    assert.deepEqual(draft, ['A note to myself', 'The excerpt does not specify.'])
  } finally {
    await act(async () => root.unmount())
    setStorageAccount(null)
    await dom.happyDOM.close()
  }
})
