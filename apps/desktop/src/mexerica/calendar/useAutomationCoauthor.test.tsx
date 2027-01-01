// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createRef, useImperativeHandle, useState } from 'react'

import type { Ref } from 'react'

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

type FormState = { draft: typeof initial; coauthor: ReturnType<typeof useAutomationCoauthor> }

function Form({ ref }: { ref: Ref<FormState> }) {
  const [draft, setDraft] = useState(initial)
  const coauthor = useAutomationCoauthor('team', draft, setDraft)

  useImperativeHandle(ref, () => ({ draft, coauthor }), [draft, coauthor])

  return null
}

test('a pending reply respects edits and cannot fill a different or cancelled destination', async () => {
  const host = dom.document.createElement('div')
  const form = createRef<FormState>()

  dom.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)

  await act(() => root.render(<Form ref={form} />))
  await act(() => form.current!.coauthor.setGoal('Tell me on Fridays about overdue orders'))
  let writing = Promise.resolve()

  await act(() => {
    writing = form.current!.coauthor.ask()
  })
  await act(() => form.current!.coauthor.change({ name: 'My name', expression: '30 10 * * 1' }))
  await act(async () => {
    answer.resolve({ name: 'Other name', hour: 8, minute: 0, days: [5] })
    await writing
  })
  assert.equal(form.current!.draft.name, 'My name')
  assert.equal(form.current!.draft.expression, '30 10 * * 1')
  assert.equal(form.current!.coauthor.preview?.expression, '30 10 * * 5')
  assert.deepEqual(form.current!.coauthor.suggested, [])
  await act(() => form.current!.coauthor.applySchedule())
  assert.equal(form.current!.draft.expression, '30 10 * * 5')
  assert.deepEqual(form.current!.coauthor.suggested, ['days'])
  answer = Promise.withResolvers()
  await act(() => {
    writing = form.current!.coauthor.ask()
  })
  await act(() => form.current!.coauthor.change({ sessionId: 'returns' }))
  await act(async () => {
    answer.resolve({ instructions: 'Ask in the old destination' })
    await writing
  })
  assert.equal(form.current!.draft.sessionId, 'returns')
  assert.equal(form.current!.draft.instructions, '')
  answer = Promise.withResolvers()
  await act(() => {
    writing = form.current!.coauthor.ask()
  })
  await act(() => form.current!.coauthor.cancel())
  await act(async () => {
    answer.resolve({ instructions: 'Cancelled' })
    await writing
  })
  assert.equal(form.current!.draft.instructions, '')
  answer = Promise.withResolvers()
  await act(() => {
    writing = form.current!.coauthor.ask()
  })
  const failure = new Error('offline')

  await act(async () => {
    answer.reject(failure)
    await writing
  })
  assert.deepEqual(failures, [failure])
  assert.equal(form.current!.coauthor.writing, false)
  assert.equal(form.current!.draft.instructions, '')
  assert.deepEqual(
    sent.map(({ sessionId }) => sessionId),
    ['orders', 'orders', 'returns', 'returns'],
  )
  await act(() => root.unmount())
})

test('a suggested time stays in preview until the calendar owner applies it', async () => {
  const host = dom.document.createElement('div')
  const form = createRef<FormState>()

  dom.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)

  try {
    answer = Promise.withResolvers()
    await act(() => root.render(<Form ref={form} />))
    await act(() => form.current!.coauthor.setGoal('Please check on Fridays at midday'))
    let writing = Promise.resolve()

    await act(() => {
      writing = form.current!.coauthor.ask()
    })
    await act(async () => {
      answer.resolve({ hour: 12, minute: 0, days: [5] })
      await writing
    })
    assert.equal(form.current!.draft.expression, initial.expression)
    assert.equal(form.current!.coauthor.preview?.expression, '0 12 * * 5')
    await act(() => form.current!.coauthor.applySchedule())
    assert.equal(form.current!.draft.expression, '0 12 * * 5')
    assert.equal(form.current!.coauthor.preview, undefined)
  } finally {
    await act(() => root.unmount())
    host.remove()
  }
})
