import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AgentTriggerItems } from '../../api/agent-trigger-types'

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
const asked: unknown[][] = []
const errors: string[] = []
let load: () => Promise<AgentTriggerItems>
let ask: () => Promise<AgentTriggerItems>

mock.module('../../api', () => ({
  api: {
    agentTriggerItems: () => load(),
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

  await act(() =>
    createRoot(host).render(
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
  errors.length = 0
  load = async () => answer('handled')
  ask = async () => answer('again')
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
