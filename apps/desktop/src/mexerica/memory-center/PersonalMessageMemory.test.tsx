// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { CenterCommand } from './contract'
import type { Message, Tab } from '../../components/agent/panel/model'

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
notifyManager.setScheduler(queueMicrotask)

mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'owner' }) }))
const opened: unknown[] = []
const failures: unknown[] = []

mock.module('./openMemory', () => ({ openMemory: (item: unknown) => opened.push(item) }))
mock.module('../../components/ui/toast', () => ({
  toast: { apiError: (_title: string, error: unknown) => failures.push(error) },
}))

const { createRoot } = await import('react-dom/client')
const { PersonalMemoryScope, SavePersonalMessage } = await import('./PersonalMessageMemory')
const fingerprint = 'f'.repeat(64)
const calls: CenterCommand[] = []
let eligible = true
let failure = false
let root: ReturnType<typeof createRoot> | undefined
const query = new QueryClient()
const body = dom.document.body
const container = dom.document.createElement('div')

body.append(container)
Object.assign(dom, {
  api: {
    memoryCenter: async (teamId: string, command: CenterCommand) => {
      assert.equal(teamId, 'team')
      calls.push(command)
      if (command.op === 'personalMessageTask') return { eligible }
      if (command.op === 'personalMessageDraft') return { text: 'A Marina', fingerprint }
      if (failure) throw new Error('Offline')

      return { memoryId: 'saved', existing: false }
    },
  },
})

const task = { sessionId: 'task' } as Tab
const message: Message = {
  id: 'message',
  role: 'user',
  parts: [{ type: 'text', text: 'Marina' }],
  metadata: {
    version: 1,
    source: 'nuphos',
    sender: { type: 'user', id: 'owner', displayName: 'Owner' },
    sentAt: '2026-12-29T00:00:00Z',
  },
}

async function mount(m = message, tab = task) {
  root ??= createRoot(container as unknown as HTMLElement)
  const current = root

  await act(async () =>
    current.render(
      <QueryClientProvider client={query}>
        <PersonalMemoryScope teamId="team" tab={tab}>
          <SavePersonalMessage message={m} />
        </PersonalMemoryScope>
      </QueryClientProvider>,
    ),
  )
}
const action = () => body.querySelector('button[aria-label="Save to personal memory"]')

async function click(label: string) {
  const button = [...body.querySelectorAll('button')].find(
    (node) => node.getAttribute('aria-label') === label || node.textContent === label,
  )

  assert.ok(button instanceof dom.HTMLButtonElement, body.textContent)
  await act(async () => button.click())
}

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  query.clear()
  eligible = true
  failure = false
  calls.length = 0
  failures.length = 0
  opened.length = 0
})

test('offers review only on an eligible task and the owner’s own direct text', async () => {
  eligible = false
  await mount()
  assert.equal(action(), null)
  eligible = true
  await act(async () => query.invalidateQueries())
  assert.ok(action())
  await mount({ ...message, metadata: { ...message.metadata!, cliTokenId: 'cli' } })
  assert.equal(action(), null)
  await mount({
    ...message,
    metadata: { ...message.metadata!, sender: { type: 'user', id: 'other', displayName: 'Other' } },
  })
  assert.equal(action(), null)
  await mount(message, { ...task, isBot: true })
  assert.equal(action(), null)
})

test('cancels without writing, preserves an edit after failure and opens the confirmed memory', async () => {
  await mount()
  await click('Save to personal memory')
  assert.equal(body.querySelector('textarea')?.value, 'A Marina')
  await click('Cancel')
  assert.deepEqual(
    calls.map(({ op }) => op),
    ['personalMessageTask', 'personalMessageDraft'],
  )

  await click('Save to personal memory')
  const text = 'Marina aprova as artes da campanha Aurora.'
  const input = body.querySelector('textarea')
  const setter = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set

  assert.ok(input && setter)
  await act(async () => {
    setter.call(input, text)
    input.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
  failure = true
  await click('Save')
  assert.equal(body.querySelector('textarea')?.value, text)
  assert.equal(failures.length, 1)
  assert.deepEqual(opened, [])
  failure = false
  await click('Save')
  assert.deepEqual(calls.at(-1), {
    op: 'rememberPersonalMessage',
    sessionId: 'task',
    messageId: 'message',
    fingerprint,
    text,
  })
  assert.deepEqual(opened, [{ id: 'saved', scope: 'personal' }])
  assert.equal(body.querySelector('textarea'), null)
})
