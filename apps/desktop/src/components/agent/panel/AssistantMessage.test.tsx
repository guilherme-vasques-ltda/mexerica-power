import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { AssistantMessage } from './AssistantMessage'

import type { Message } from './model'

const notice =
  'Not run: a new message cancelled the pending approval. Ask again if you still want it.'

function rendered(errorText: string, streaming: boolean, toolName = 'Bash') {
  const message: Message = {
    id: 'reply',
    role: 'assistant',
    createdAt: 2,
    parts: [
      {
        type: 'tool',
        toolCallId: 'command',
        toolName,
        state: 'output-error',
        input: toolName ? { command: 'printf test' } : {},
        errorText,
      },
      { type: 'text', text: 'Ready for your next request.' },
    ],
  }
  const html = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(AssistantMessage, { message, streaming, now: 2 }),
    ),
  )
  const window = new Window()

  window.document.body.innerHTML = html

  return window.document
}

for (const streaming of [true, false])
  test(`superseded approval guidance stays visible outside folded work (streaming=${streaming})`, () => {
    const document = rendered(notice, streaming)
    const line = document.querySelector('[role="status"]')

    assert.equal(
      line?.textContent,
      'Not run: a new message cancelled the approval for "printf test". Ask again if you still want it.',
    )
    assert.equal(line?.closest('[aria-hidden="true"], [inert]'), null)
    assert.equal(document.querySelectorAll('[role="status"]').length, 1)
  })

test('a command titled with itself is named in its cancelled approval', () => {
  assert.equal(
    rendered(notice, false, 'printf test').querySelector('[role="status"]')?.textContent,
    'Not run: a new message cancelled the approval for "printf test". Ask again if you still want it.',
  )
})

test('a normal denial or stop is not described as a new-message cancellation', () => {
  for (const reason of ['Permission denied', 'Permission request was cancelled'])
    assert.equal(rendered(reason, false).querySelector('[role="status"]'), null)
})

for (const streaming of [true, false])
  test(`activity precedes the cancellation reason and the reply follows (streaming=${streaming})`, () => {
    const document = rendered(notice, streaming)
    const activity = document.querySelector('[data-chat-fold]')
    const line = document.querySelector('[role="status"]')

    assert.ok(activity && line)
    assert.ok(activity.compareDocumentPosition(line) & 4, 'activity must precede the outcome')
    assert.ok(
      document.body.textContent.indexOf('Not run:') <
        document.body.textContent.indexOf('Ready for your next request.'),
    )
  })

test('an approval without an action label still explains the cancelled request', () => {
  const document = rendered(notice, false, '')

  assert.equal(
    document.querySelector('[role="status"]')?.textContent,
    'Not run: a new message cancelled the approval for "Using a tool". Ask again if you still want it.',
  )
})

test('changing the activity detail level keeps errors and approvals, hides successful steps, and reveals them on find', async () => {
  const { Window: HappyWindow } = await import('happy-dom')
  const { act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { locateChatTarget } = await import('./chatTarget')
  const { setActivityDetailLevel, DEFAULT_ACTIVITY_DETAIL_LEVEL } =
    await import('../../../mexerica/activity-detail/preference')
  const { setActivityFindQuery } = await import('../../../mexerica/activity-detail/find')
  const dom = new HappyWindow()
  const values = {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    CSS: { escape: (id: string) => id },
    getComputedStyle: (node: { overflowY?: string }) => ({
      overflowY: node.overflowY ?? 'visible',
    }),
    requestAnimationFrame: () => 0,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const original = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const message: Message = {
    id: 'reply',
    role: 'assistant',
    createdAt: 2,
    parts: [
      {
        type: 'tool',
        toolCallId: 'success',
        toolName: 'Bash',
        state: 'output-available',
        input: { command: 'printf test' },
        output: { stdout: 'ok' },
      },
      {
        type: 'tool',
        toolCallId: 'failure',
        toolName: 'Bash',
        state: 'output-error',
        input: { command: 'false' },
        errorText: 'Boom',
      },
      {
        type: 'tool',
        toolCallId: 'approval',
        toolName: 'Bash',
        state: 'approval-requested',
        input: { command: 'rm -rf tmp' },
      },
      { type: 'text', text: 'Checking the needle.', phase: 'commentary' },
      { type: 'text', text: 'All done.', phase: 'final_answer' },
    ],
  }
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const render = () =>
    act(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client: new QueryClient() },
          createElement(AssistantMessage, { message, streaming: false, now: 2 }),
        ),
      ),
    )

  try {
    setActivityDetailLevel(DEFAULT_ACTIVITY_DETAIL_LEVEL)
    await render()
    assert.ok(container.querySelector('[data-tool-call-id="success"]:not([data-chat-fold-anchor])'))

    await act(() => setActivityDetailLevel('zen'))
    assert.ok(container.querySelector('[data-tool-call-id="failure"]'), 'error stays visible')
    assert.ok(container.querySelector('[data-tool-call-id="approval"]'), 'approval stays visible')
    assert.ok(container.textContent?.includes('All done.'))
    assert.equal(
      container.querySelector('[data-tool-call-id="success"]:not([data-chat-fold-anchor])'),
      null,
    )
    assert.ok(container.textContent?.includes('Show 2 hidden steps'))
    assert.ok(container.querySelector('[data-chat-fold-anchor][data-tool-call-id="success"]'))
    assert.ok(!container.textContent?.includes('Checking the needle.'))

    await act(() => setActivityFindQuery('needle'))
    assert.ok(container.textContent?.includes('Checking the needle.'), 'find reveals hidden text')
    await act(() => setActivityFindQuery(''))
    assert.ok(!container.textContent?.includes('Checking the needle.'))

    await act(() => setActivityDetailLevel('everything'))
    assert.ok(container.querySelector('[data-tool-call-id="success"]:not([data-chat-fold-anchor])'))
    assert.ok(!container.textContent?.includes('hidden steps'))

    await act(() => setActivityDetailLevel('zen'))
    let located = true

    await act(() => {
      located = locateChatTarget(container, { toolCallId: 'success' })
    })
    assert.equal(located, false, 'the hidden anchor asks the disclosure to open before locating')
    assert.ok(
      container.querySelector('[data-tool-call-id="success"]:not([data-chat-fold-anchor])'),
      'target reveals the step',
    )
    let revealAnchor = true

    await act(() => {
      revealAnchor = locateChatTarget(container, { toolCallId: 'success' })
    })
    assert.equal(revealAnchor, true)
  } finally {
    setActivityFindQuery('')
    setActivityDetailLevel(DEFAULT_ACTIVITY_DETAIL_LEVEL)
    await act(() => root.unmount())
    await dom.happyDOM.close()
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})
