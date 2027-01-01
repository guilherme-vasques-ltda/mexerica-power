// In a low window the top of the card is out of sight: how much and to whom stay beside the buttons.
import assert from 'node:assert/strict'

import { expect, test } from 'bun:test'
import { Window } from 'happy-dom'

import { SURFACES } from '../approvals/test-surfaces'

import type { Payment } from './payment-field'

type Seen = { target: Element; intersectionRatio: number }

const dom = new Window()
const watched = new Map<Element, (entries: Seen[]) => void>()

class Observer {
  private readonly tell: (entries: Seen[]) => void

  constructor(tell: (entries: Seen[]) => void) {
    this.tell = tell
  }

  observe(element: Element) {
    watched.set(element, this.tell)
  }

  disconnect() {
    watched.clear()
  }
}

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  ResizeObserver: dom.ResizeObserver,
  IntersectionObserver: Observer,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const { act } = await import('react')
const { createRoot } = await import('react-dom/client')

/** The card, and what it says right above its buttons once `hidden` parts are out of sight. */
function drawn(payment: Payment) {
  const box = dom.document.createElement('div') as unknown as HTMLElement

  dom.document.body.append(box as never)
  const root = createRoot(box)

  act(() => root.render(SURFACES.chat({ title: 'mcp__bank__pay', input: {}, payment })))
  const title = box.querySelector(payment.amount ? '[id$=title]' : '[data-payment-amount]')!
  const receiver = box.querySelector('[data-payment-receiver]')!

  return {
    beside(hidden: { title?: boolean; receiver?: boolean }) {
      act(() => {
        for (const [target, out] of [
          [title, hidden.title],
          [receiver, hidden.receiver],
        ] as const)
          watched.get(target)!([{ target, intersectionRatio: out ? 0 : 1 }])
      })
      const buttons = [...box.querySelectorAll('button')].find((one) =>
        one.textContent.startsWith('Pay'),
      )!.parentElement!

      return buttons.previousElementSibling!.textContent
    },
    close: () => act(() => root.unmount()),
  }
}

const PAYMENT: Payment = { amount: '150', currency: 'BRL', to: 'sol@papelaria.example' }

test('what a low window hides is said beside the buttons, and nothing else', () => {
  const card = drawn(PAYMENT)

  expect(card.beside({})).toBe('')
  expect(card.beside({ title: true })).toBe('AmountR$150.00')
  expect(card.beside({ title: true, receiver: true })).toBe(
    'AmountR$150.00Who receives itsol@papelaria.example',
  )
  expect(card.beside({})).toBe('')
  card.close()
  assert.equal(watched.size, 0)
})

test('what the request does not say is missing there too', () => {
  const card = drawn({ amount: '150' })

  expect(card.beside({ title: true, receiver: true })).toBe(
    'Amount150 (Currency: Not given)Who receives itNot given',
  )
  card.close()
  const empty = drawn({ to: 'Sol' })

  expect(empty.beside({ title: true })).toBe('AmountNot given')
  empty.close()
})
