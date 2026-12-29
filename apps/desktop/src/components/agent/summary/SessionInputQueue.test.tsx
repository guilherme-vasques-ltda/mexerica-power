import assert from 'node:assert/strict'

import { jest, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'

import { SessionInputQueue } from './SessionInputQueue'

import type { SessionInputRequest } from './sessionInputRequests'

function request(id: string, question: string, snoozedUntil?: string): SessionInputRequest {
  return {
    sessionId: `session-${id}`,
    teamId: 'team',
    title: `Task ${id}`,
    firstMessage: '',
    messageCount: 1,
    createdAt: '2026-10-27T00:00:00Z',
    lastActiveAt: '2026-10-27T00:00:00Z',
    inputRequest: {
      id: `question-${id}`,
      category: 'preference',
      question,
      askedAt: '2026-10-27T01:00:00Z',
      status: 'open',
      snoozedUntil,
    },
  }
}

const render = (requests: SessionInputRequest[], loaded = true) =>
  renderToStaticMarkup(
    <SessionInputQueue requests={requests} failed={false} loaded={loaded} onSelect={() => {}} />,
  )

test('a question snoozed to a time still to come leaves the list and the count', () => {
  const markup = render([
    request('a', 'Which layout?'),
    request('b', 'Ship on Friday?', '2999-01-01T09:00:00Z'),
  ])

  assert.match(markup, /Needs your input · 1/)
  assert.match(markup, /Which layout\?/)
  assert.doesNotMatch(markup, /Ship on Friday\?/)
})

test('with every question snoozed the section reads as empty', () => {
  const markup = render([request('b', 'Ship on Friday?', '2999-01-01T09:00:00Z')])

  assert.doesNotMatch(markup, /Needs your input ·/)
  assert.match(markup, /No questions waiting for you\./)
  assert.doesNotMatch(markup, /Ship on Friday\?/)
})

test('a question whose snooze time has passed is listed again', () => {
  const markup = render([request('c', 'Rename the Bot?', '2026-01-01T09:00:00Z')])

  assert.match(markup, /Needs your input · 1/)
  assert.match(markup, /Rename the Bot\?/)
})

test('only snoozed questions listed while loading still shows the loading line', () => {
  const markup = render([request('b', 'Ship on Friday?', '2999-01-01T09:00:00Z')], false)

  assert.match(markup, /Checking for questions\.\.\./)
})

test('a snooze that ends while nothing else happens brings its question back', async () => {
  const dom = new Window()
  const globals = { window: dom, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true }
  const before = Object.keys(globals).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  Object.assign(globalThis, globals)
  jest.useFakeTimers()
  const root = createRoot(dom.document.body as unknown as HTMLElement)

  try {
    const until = new Date(Date.now() + 60_000).toISOString()

    await act(() =>
      root.render(
        <SessionInputQueue
          requests={[request('b', 'Ship on Friday?', until)]}
          failed={false}
          loaded
          onSelect={() => {}}
        />,
      ),
    )
    assert.match(dom.document.body.innerHTML, /No questions waiting for you\./)

    act(() => void jest.advanceTimersByTime(75_000))
    assert.match(dom.document.body.innerHTML, /Needs your input · 1/)
    assert.match(dom.document.body.innerHTML, /Ship on Friday\?/)
  } finally {
    act(() => root.unmount())
    jest.useRealTimers()
    for (const [key, was] of before)
      if (was) Object.defineProperty(globalThis, key, was)
      else Reflect.deleteProperty(globalThis, key)
  }
})
