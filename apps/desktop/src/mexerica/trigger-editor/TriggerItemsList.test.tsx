import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type {
  AgentTrigger,
  AgentTriggerItems,
  AgentTriggerQuote,
} from '../../api/agent-trigger-types'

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
let viewer = 'owner'

mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: viewer }) }))
mock.module('../../components/ui/select', () => ({
  AppSelect: ({
    value,
    onValueChange,
    options,
  }: {
    value: string
    onValueChange: (value: string) => void
    options: { value: string; label: string }[]
  }) =>
    createElement(
      'select',
      {
        value,
        onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onValueChange(e.target.value),
      },
      options.map(({ value, label }) => createElement('option', { key: value, value }, label)),
    ),
}))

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
const { TriggerResultsButton } = await import('./TriggerResultsButton')
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))

async function show(
  opened: string[] = [],
  options?: { filterable?: boolean; trigger?: AgentTrigger },
) {
  const host = document.createElement('div')

  document.body.append(host)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  const root = createRoot(host)

  dispose.push(() => {
    root.unmount()
    client.clear()
    host.remove()
  })
  const onOpenConversation = (id: string) => opened.push(id)
  const render = () =>
    act(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          options?.trigger
            ? createElement(TriggerResultsButton, {
                teamId: 't',
                trigger: options.trigger,
                onOpenConversation,
              })
            : createElement(TriggerItemsList, {
                teamId: 't',
                triggerId: 'trg',
                filterable: options?.filterable,
                onOpenConversation,
              }),
        ),
      ),
    )

  await render()
  await settle()

  return {
    host,
    client,
    render,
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
  viewer = 'owner'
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

test('the results selector separates last run outcomes, current pending items and completed jobs', async () => {
  const data = answer('handled')

  data.lastRun!.left = 7
  data.items.push(
    { id: 'i3', key: 'order:3', status: 'again' },
    { id: 'i4', key: 'order:4', status: 'handled', jobPhase: 'completed' },
    { id: 'i5', key: 'order:5', status: 'failed' },
  )
  load = async () => data
  const { host } = await show([], { filterable: true })
  const select = host.querySelector('select')!

  assert.equal(host.querySelector('time')?.getAttribute('datetime'), data.lastRun?.at)
  assert.match(host.textContent ?? '', /7 left for the next run/u)
  assert.match(select.textContent ?? '', /Pending items \(3\)Completed jobs \(1\)/u)
  await act(() => {
    select.value = 'pending'
    select.dispatchEvent(new dom.Event('change', { bubbles: true }) as unknown as Event)
  })
  assert.deepEqual(
    [...host.querySelectorAll('li bdi')].map((item) => item.textContent),
    ['order:2', 'order:3', 'order:5'],
  )
  await act(() => {
    select.value = 'completed'
    select.dispatchEvent(new dom.Event('change', { bubbles: true }) as unknown as Event)
  })
  assert.match(host.querySelector('ul')?.textContent ?? '', /order:4.*Job completed/u)
  assert.doesNotMatch(host.querySelector('ul')?.textContent ?? '', /Order 1/u)
})

test('a failed recheck hides previously loaded private items and closes the quote', async () => {
  load = async () => withQuotes()
  const { host, press, client } = await show()

  await press('Open quote')
  assert.match(document.body.textContent ?? '', /Bound quote/u)
  load = () => Promise.reject(new Error('access lost'))
  await act(() => client.invalidateQueries())
  await settle()
  assert.match(host.textContent ?? '', /Could not load the items/u)
  assert.doesNotMatch(document.body.textContent ?? '', /Order 1|Bound quote/u)
})

test('only the current owner opens the private results and an accessible job', async () => {
  const trigger: AgentTrigger = {
    id: 'trg',
    userId: 'owner',
    teamId: 't',
    name: 'Workshop orders',
    triggerType: 'cron',
    messageTemplate: 'Check for orders',
    enabled: true,
    itemJobs: true,
    createdAt: '2026-12-22T09:00:00Z',
    updatedAt: '2026-12-22T09:00:00Z',
  }
  const opened: string[] = []
  const { host, press, render } = await show(opened, { trigger })

  await press('View results')
  const dialog = document.querySelector('[role="dialog"]')!

  assert.match(dialog.textContent ?? '', /Private results.*Workshop orders.*Order 1/u)
  const open = dialog.querySelector<HTMLButtonElement>(
    'button[aria-label="Open the job of Order 1"]',
  )!

  await act(() => open.click())
  assert.deepEqual(opened, ['job-1'])
  await press('View results')
  viewer = 'another-member'
  await render()
  assert.doesNotMatch(host.textContent ?? '', /View results/u)
  assert.doesNotMatch(document.body.textContent ?? '', /Order 1/u)
})
