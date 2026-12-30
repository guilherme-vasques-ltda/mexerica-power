// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useState } from 'react'

import type {
  AutomationDraftRequest,
  AutomationSuggestion,
} from '../../../shared/mexerica/automation-draft'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  Node: dom.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })
const sent: AutomationDraftRequest[] = []
const failures: unknown[] = []

mock.module('../../components/ui/toast', () => ({
  toast: { apiError: (_title: string, error: unknown) => failures.push(error) },
}))
let answer = Promise.withResolvers<AutomationSuggestion>()

Object.assign(dom, {
  api: {
    mexericaSuggestAutomationDraft: (request: AutomationDraftRequest) => {
      sent.push(request)

      return answer.promise
    },
  },
})
const { createRoot } = await import('react-dom/client')
const { useAutomationCoauthor } = await import('./useAutomationCoauthor')

const initial = {
  name: '',
  instructions: '',
  sessionId: 'orders',
  expression: '0 9 * * 1',
  zone: 'UTC',
}

let result: ReturnType<typeof useAutomationCoauthor>
let current = initial

function Form() {
  const [draft, setDraft] = useState(initial)

  current = draft
  result = useAutomationCoauthor('team', draft, setDraft)

  return null
}

test('a pending reply respects edits and cannot fill a different or cancelled destination', async () => {
  const host = dom.document.createElement('div')

  dom.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)

  await act(() => root.render(<Form />))
  await act(() => result.setGoal('Tell me on Fridays about overdue orders'))
  let writing = Promise.resolve()

  await act(() => {
    writing = result.ask()
  })
  await act(() => result.change({ name: 'My name', expression: '30 10 * * 1' }))
  await act(async () => {
    answer.resolve({ name: 'Other name', hour: 8, minute: 0, days: [5] })
    await writing
  })
  assert.equal(current.name, 'My name')
  assert.equal(current.expression, '30 10 * * 1')
  assert.equal(result.preview?.expression, '30 10 * * 5')
  assert.deepEqual(result.suggested, [])
  await act(() => result.applySchedule())
  assert.equal(current.expression, '30 10 * * 5')
  assert.deepEqual(result.suggested, ['days'])
  answer = Promise.withResolvers()
  await act(() => {
    writing = result.ask()
  })
  await act(() => result.change({ sessionId: 'returns' }))
  await act(async () => {
    answer.resolve({ instructions: 'Ask in the old destination' })
    await writing
  })
  assert.equal(current.sessionId, 'returns')
  assert.equal(current.instructions, '')
  answer = Promise.withResolvers()
  await act(() => {
    writing = result.ask()
  })
  await act(() => result.cancel())
  await act(async () => {
    answer.resolve({ instructions: 'Cancelled' })
    await writing
  })
  assert.equal(current.instructions, '')
  answer = Promise.withResolvers()
  await act(() => {
    writing = result.ask()
  })
  const failure = new Error('offline')

  await act(async () => {
    answer.reject(failure)
    await writing
  })
  assert.deepEqual(failures, [failure])
  assert.equal(result.writing, false)
  assert.equal(current.instructions, '')
  assert.deepEqual(
    sent.map(({ sessionId }) => sessionId),
    ['orders', 'orders', 'returns', 'returns'],
  )
  await act(() => root.unmount())
})

test('a suggested time stays in preview until the calendar owner applies it', async () => {
  const host = dom.document.createElement('div')

  dom.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)

  try {
    answer = Promise.withResolvers()
    await act(() => root.render(<Form />))
    await act(() => result.setGoal('Please check on Fridays at midday'))
    let writing = Promise.resolve()

    await act(() => {
      writing = result.ask()
    })
    await act(async () => {
      answer.resolve({ hour: 12, minute: 0, days: [5] })
      await writing
    })
    assert.equal(current.expression, initial.expression)
    assert.equal(result.preview?.expression, '0 12 * * 5')
    await act(() => result.applySchedule())
    assert.equal(current.expression, '0 12 * * 5')
    assert.equal(result.preview, undefined)
  } finally {
    await act(() => root.unmount())
    host.remove()
  }
})
