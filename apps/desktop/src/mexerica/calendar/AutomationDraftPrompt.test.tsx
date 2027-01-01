import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, createRef, useImperativeHandle, useState } from 'react'

import type { Ref } from 'react'

const dom = new Window()

const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

mock.module('../../components/ui/toast', () => ({ toast: { apiError: () => {} } }))

const asked: unknown[] = []
let answer = Promise.withResolvers<unknown>()

Object.assign(dom, {
  api: {
    mexericaAutomationDraftOffered: async () => true,
    mexericaSuggestAutomationDraft: (request: unknown) => {
      asked.push(request)

      return answer.promise
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { AutomationDraftPrompt } = await import('./AutomationDraftPrompt')
const { useAutomationCoauthor } = await import('./useAutomationCoauthor')

const EXAMPLE =
  'Every Monday at 9:00, summarize my overdue orders in this conversation. Do not send anything to the team.'

type Coauthor = ReturnType<typeof useAutomationCoauthor>

function Form({ ref }: { ref: Ref<Coauthor> }) {
  const [draft, setDraft] = useState({
    name: '',
    instructions: '',
    sessionId: 'orders',
    expression: '0 14 * * 2',
    zone: 'UTC',
  })

  const form = useAutomationCoauthor('team', draft, setDraft)

  useImperativeHandle(ref, () => form, [form])

  return createElement(AutomationDraftPrompt, {
    teamId: 'team',
    available: true,
    destination: 'Orders',
    draft: form,
  })
}

const button = (label: string) =>
  [...dom.document.querySelectorAll('button')].find((row) => row.textContent === label)
const field = () => dom.document.querySelector('textarea')!

test('the example fills only an empty description, asks nothing and is not overwritten', async () => {
  const host = dom.document.createElement('div')

  dom.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)
  const form = createRef<Coauthor>()

  await act(async () => root.render(createElement(Form, { ref: form })))
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)))

  const use = button('Use example')!

  await act(async () => {
    use.click()
    use.click()
  })
  assert.equal(field().value, EXAMPLE)
  assert.equal(dom.document.activeElement, field())
  assert.equal(button('Use example'), undefined)
  assert.equal(asked.length, 0)

  await act(async () => form.current!.setGoal(' '))
  assert.equal(button('Use example'), undefined)
  assert.equal(field().value, ' ')

  await act(async () => form.current!.setGoal('Weekly stock check'))
  await act(async () => void form.current!.ask())
  await act(async () => form.current!.setGoal(''))
  await act(async () => button('Use example')!.click())
  await act(async () => {
    answer.resolve({ name: 'Late answer', instructions: 'Old', hour: 8, minute: 0, days: [5] })
  })
  assert.equal(field().value, EXAMPLE)
  assert.equal(dom.document.body.textContent!.includes('Suggested by the Bot'), false)

  await act(async () => form.current!.change({ sessionId: 'stock' }))
  assert.equal(field().value, EXAMPLE)

  answer = Promise.withResolvers()
  await act(async () => void form.current!.ask())
  await act(async () => {
    answer.resolve({ name: 'Orders', hour: 9, minute: 0, days: [1] })
  })
  assert.match(dom.document.body.textContent!, /Conversation · Orders/)
  await act(async () => root.unmount())
})
