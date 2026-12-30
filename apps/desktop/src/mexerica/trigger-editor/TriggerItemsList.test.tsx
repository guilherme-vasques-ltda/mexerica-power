import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AgentTriggerItems, AgentTriggerQuote } from '../../api/agent-trigger-types'

const answer = (status: 'handled' | 'again'): AgentTriggerItems => ({
  total: 150,
  lastRun: { at: '2026-12-22T09:00:00Z', new: 3, redone: 1, already: 12, failed: 0, left: 0 },
  items: [
    {
      id: 'i1',
      key: 'order:1',
      status,
      handledAt: '2026-12-22T09:00:00Z',
      job: { sessionId: 'job-1', title: 'Order 1' },
    },
    { id: 'i2', key: 'order:2', status: 'waiting' },
  ],
})
const dispose: (() => void)[] = []
const asked: unknown[][] = []
const openedQuotes: unknown[][] = []
let openQuote: () => Promise<AgentTriggerQuote>
const errors: string[] = []
let load: () => Promise<AgentTriggerItems>
let ask: () => Promise<AgentTriggerItems>

mock.module('../../api', () => ({
  api: {
    agentTriggerItems: () => load(),
    agentTriggerQuote: (...args: unknown[]) => {
      openedQuotes.push(args)

      return openQuote()
    },
    agentTriggerItemAgain: (...args: unknown[]) => {
      asked.push(args)

      return ask()
    },
  },
}))
mock.module('../../components/ui/toast', () => ({
  toastManager: { close: () => {} },
  toast: { apiError: (title: string) => errors.push(title) },
}))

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

const { createRoot } = await import('react-dom/client')
const { TriggerItemsList } = await import('./TriggerItemsList')
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))

async function show(opened: string[] = []) {
  const host = document.createElement('div')

  document.body.append(host)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  const root = createRoot(host)

  dispose.push(() => {
    root.unmount()
    client.clear()
    host.remove()
  })
  await act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(TriggerItemsList, {
          teamId: 't',
          triggerId: 'trg',
          onOpenConversation: (id: string) => opened.push(id),
        }),
      ),
    ),
  )
  await settle()

  return {
    host,
    press: async (label: string) => {
      const button = [...host.querySelectorAll('button')].find((one) => one.textContent === label)

      assert.ok(button, label)
      await act(() => button.click())
      await settle()
    },
  }
}

beforeEach(() => {
  asked.length = 0
  openedQuotes.length = 0
  openQuote = async () => ({ title: 'Bound quote', content: 'First revision text', revision: 1 })
  errors.length = 0
  load = async () => answer('handled')
  ask = async () => answer('again')
})

afterEach(async () => {
  await act(() => {
    for (const cleanup of dispose.splice(0)) cleanup()
  })
})

test('it says what the last run did, without the zeros, and opens the job', async () => {
  const opened: string[] = []
  const { host, press } = await show(opened)

  assert.match(host.textContent ?? '', /3 new · 1 redone · 12 already handled/u)
  assert.doesNotMatch(host.textContent ?? '', /failed/u)
  assert.match(host.textContent ?? '', /Showing the latest 2 of 150 items/u)
  await press('Open')
  assert.deepEqual(opened, ['job-1'])
})

test('an item is asked for again and taken back; one still waiting has no button', async () => {
  const { host, press } = await show()

  assert.equal(host.querySelectorAll('button').length, 2)
  await press('Handle again')
  assert.deepEqual(asked[0], ['trg', 'i1', true, 't'])
  await press('Undo')
  assert.deepEqual(asked[1], ['trg', 'i1', false, 't'])
})

test('a refusal is told and the list stays', async () => {
  ask = () => Promise.reject(new Error('offline'))
  const { host, press } = await show()

  await press('Handle again')
  assert.deepEqual(errors, ['Could not update the item'])
  assert.match(host.textContent ?? '', /Order 1/u)
})

test('no items and a failed load each say so', async () => {
  load = async () => ({ total: 0, items: [] })
  assert.match((await show()).host.textContent ?? '', /No items yet/u)
  load = () => Promise.reject(new Error('offline'))
  const { host, press } = await show()

  assert.match(host.textContent ?? '', /Could not load the items/u)
  load = async () => answer('handled')
  await press('Try again')
  assert.match(host.textContent ?? '', /Order 1/u)
})

const withQuotes = (): AgentTriggerItems => {
  const data = answer('handled')
  const first = data.items[0]!

  return {
    total: 2,
    items: [
      { ...first, jobPhase: 'completed', quote: { status: 'delivered', versionId: 'bound-v1' } },
      {
        ...first,
        id: 'i2',
        key: 'order:2',
        jobPhase: 'completed',
        job: { sessionId: 'job-2', title: 'Order 2' },
        quote: { status: 'missing' },
      },
    ],
  }
}

test('the same list shows work and quote separately and opens the exact requested revision', async () => {
  load = async () => withQuotes()
  const opened: string[] = []
  const { host, press } = await show(opened)

  assert.match(host.textContent ?? '', /Job completed/u)
  assert.match(host.textContent ?? '', /Quote · Delivered/u)
  assert.match(host.textContent ?? '', /Quote · Quote missing/u)
  await press('Check job')
  assert.deepEqual(opened, ['job-2'])
  assert.deepEqual(asked, [])
  await press('Open quote')
  assert.deepEqual(openedQuotes, [['trg', 'i1', 'bound-v1', 't']])
  const dialog = document.querySelector('[role="dialog"]')

  assert.match(dialog?.textContent ?? '', /Revision 1.*Bound quote.*First revision text/u)
})

test('a stale delivery is refreshed on a refusal and does not open cached text', async () => {
  load = async () => withQuotes()
  const { host, press } = await show()

  openQuote = () => Promise.reject(new Error('revoked'))
  load = async () => ({
    total: 2,
    items: withQuotes().items.map((item) => ({ ...item, quote: { status: 'unconfirmed' } })),
  })
  await press('Open quote')
  assert.deepEqual(openedQuotes, [['trg', 'i1', 'bound-v1', 't']])
  assert.deepEqual(errors, ['Could not open the quote'])
  assert.match(host.textContent ?? '', /Unconfirmed/u)
  assert.doesNotMatch(
    document.querySelectorAll('[role="dialog"]').item(0)?.textContent ?? '',
    /First revision text/u,
  )
})
