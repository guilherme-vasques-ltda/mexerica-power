// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { InboxQuestion } from '../../views/inbox/inboxItems.ts'

let now = Date.parse('2026-12-31T18:00:00Z')

mock.module('../bot-bridge/stateText', () => ({
  useNow: () => now,
}))

const { OldestQuestion } = await import('./OldestQuestion.tsx')
const { oldestLabel } = await import('./oldest.ts')

const ask = (id: string, askedAt: string, question: string): InboxQuestion =>
  ({
    conversation: { sessionId: 'loja', title: 'Loja' },
    request: { id, category: 'preference', question, askedAt, status: 'open' },
  }) as InboxQuestion

const morning = ask('a-10', '2026-12-29T18:00:00Z', 'Confirmar o frete para Manaus?')
const afternoon = ask('b-14', '2026-12-31T14:00:00Z', 'Publicar a lista nova?')

async function render(rows: InboxQuestion[], loadedOnly: boolean, onOpen: (id: string) => void) {
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const originals = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const draw = () =>
    act(() => {
      root.render(createElement(OldestQuestion, { rows, loadedOnly, onOpen }))
    })

  await draw()

  return {
    container,
    draw,
    close: async () => {
      await act(() => root.unmount())
      await dom.happyDOM.close()
      for (const [key, descriptor] of originals) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor)
        else Reflect.deleteProperty(globalThis, key)
      }
    },
  }
}

test('one question shows nothing; two show the oldest, and opening only names that id', async () => {
  const opened: string[] = []
  const one = await render([morning], false, (id) => opened.push(id))

  assert.equal(one.container.querySelector('[data-oldest-question]'), null)
  await one.close()

  const view = await render([afternoon, morning], false, (id) => opened.push(id))
  const row = view.container.querySelector('[data-oldest-question]')
  const button = view.container.querySelector('button')

  assert.equal(row?.getAttribute('data-oldest-question'), 'a-10')
  assert.equal(view.container.querySelector('p[id]')?.textContent, morning.request.question)
  assert.equal(button?.textContent, 'Open')
  assert.equal(button?.getAttribute('type'), 'button')
  assert.equal(button?.getAttribute('aria-describedby'), 'oldest-question-a-10')
  assert.equal(
    view.container.querySelector('time')?.textContent,
    oldestLabel(morning.request.askedAt, now, 'en', false),
  )
  assert.equal(view.container.textContent?.includes('Approve'), false)
  assert.equal(view.container.textContent?.includes('Send'), false)
  assert.equal(view.container.innerHTML.includes('left-'), false)
  assert.equal(view.container.innerHTML.includes('right-'), false)

  await act(async () => button?.click())
  assert.deepEqual(opened, ['a-10'])
  assert.equal(
    view.container.querySelector('[data-oldest-question]'),
    row,
    'opening does not remove it',
  )
  await view.close()
})

test('the age follows the clock, and an incomplete listing does not say it is the oldest of all', async () => {
  const view = await render([afternoon, morning], true, () => {})
  const time = () => view.container.querySelector('time')?.textContent

  assert.equal(time(), oldestLabel(morning.request.askedAt, now, 'en', true))
  assert.match(time() ?? '', /loaded/)
  now += 86_400_000
  await view.draw()
  assert.equal(time(), oldestLabel(morning.request.askedAt, now, 'en', true))
  assert.notEqual(time(), oldestLabel(morning.request.askedAt, now - 86_400_000, 'en', true))
  await view.close()
})
