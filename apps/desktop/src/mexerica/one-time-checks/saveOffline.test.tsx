import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AgentTrigger } from '../../api/agent-trigger-types'

const trigger: AgentTrigger = {
  id: 'trg-1',
  userId: 'u-1',
  name: 'Weekly digest',
  triggerType: 'cron',
  cronExpression: '0 9 * * 1',
  timeZone: 'UTC',
  targetSessionId: 'task-1',
  messageTemplate: 'Summarise the week.',
  enabled: true,
  canManage: true,
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z',
}
const check = {
  id: 'check-1',
  sessionId: 'task-1',
  createdBy: 'bot',
  label: 'Site',
  http: { url: 'https://example.com', method: 'GET', expectStatus: 200, expectBodyContains: null },
  dueAt: '2030-01-01T09:00:00Z',
  status: 'proposed',
  outcome: null,
}
const attempts: string[] = []
let online = false

const dom = new Window()

Object.assign(dom, {
  api: {
    agentGetTrigger: async () => trigger,
    agentUpdateTrigger: async () => {
      attempts.push('update')
      if (!online) throw new Error('fetch failed')

      return trigger
    },
    mexericaHome: async (_teamId: string, { kind }: { kind: string }) => {
      if (kind === 'checks') return { ok: true, value: { checks: [check] } }
      if (kind !== 'capabilities') attempts.push(kind)

      return online ? { ok: true, value: {} } : { ok: false, status: 0, message: 'fetch failed' }
    },
  },
})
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
const { toastManager } = await import('../../components/ui/toast')
const { NewCheckDialog } = await import('./NewCheckDialog')
const { OneTimeChecksPanel } = await import('./OneTimeChecksPanel')
const { TriggerEditModal } = await import('../trigger-editor/TriggerEditModal')

/** The notices on screen. */
const shown = new Map<string, { title: unknown; description: unknown }>()
const notices = () => [...shown.values()]

toastManager.add = ({ id = '', title, description }) => {
  shown.set(id, { title, description })

  return id
}
toastManager.close = (id) => {
  if (id !== undefined) shown.delete(id)
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)))
let unmount: (() => void) | undefined

async function mount(element: ReturnType<typeof createElement>) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } })

  unmount = () => {
    root.unmount()
    client.clear()
  }
  await act(async () => root.render(createElement(QueryClientProvider, { client }, element)))
  await settle()
}

async function type(input: Element | null | undefined, value: string) {
  assert.ok(input)
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set?.call(
      input,
      value,
    )
    input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
}

async function press(label: string) {
  const button = [...dom.document.querySelectorAll('button')].findLast(
    (b) => b.textContent === label,
  )

  assert.ok(button, label)
  await act(async () => button.click())
  await settle()
}

afterEach(async () => {
  await act(async () => unmount?.())
  dom.document.body.replaceChildren()
  attempts.length = 0
  shown.clear()
  online = false
})

test('Schedule check says so when the server does not answer, until a new try works', async () => {
  let created = false

  await mount(
    createElement(NewCheckDialog, {
      teamId: 'team',
      conversations: [{ sessionId: 'task-1', title: 'Task' }],
      onCreated: () => {
        created = true
      },
      onClose: () => {},
    }),
  )
  const field = (selector: string) => dom.document.querySelector(selector) as unknown as Element

  await type(field('input[maxlength="120"]'), 'Site')
  await type(field('input[inputmode="url"]'), 'https://example.com')
  await act(async () => dom.document.querySelector<HTMLElement>('input[type="checkbox"]')?.click())
  await press('Schedule check')
  assert.deepEqual(attempts, ['createCheck'])
  assert.equal(created, false)
  assert.deepEqual(notices(), [
    {
      title: 'Could not schedule the check',
      description: 'Check your connection and try again.',
    },
  ])
  online = true
  await press('Schedule check')
  assert.deepEqual(attempts, ['createCheck', 'createCheck'])
  assert.equal(created, true)
  assert.deepEqual(notices(), [])
})

test('Save changes says so when the server does not answer, until a new try works', async () => {
  await mount(
    createElement(TriggerEditModal, { teamId: 'team', triggerId: 'trg-1', onClose: () => {} }),
  )
  await type(dom.document.querySelector('input') as unknown as Element, 'New name')
  await press('Save changes')
  assert.deepEqual(attempts, ['update'])
  assert.deepEqual(notices(), [
    {
      title: 'Could not update triggers. Try again.',
      description: 'Check your connection and try again.',
    },
  ])
  online = true
  await press('Save changes')
  assert.deepEqual(attempts, ['update', 'update'])
  assert.deepEqual(notices(), [])
})

for (const [label, kind] of [
  ['Accept', 'approveCheck'],
  ['Cancel check', 'cancelCheck'],
] as const)
  test(`${label} says so when the server does not answer, until a new try works`, async () => {
    const confirm = async () => {
      await press(label)
      assert.ok(dom.document.querySelector('[role="alertdialog"]'))
      await press(label)
    }

    await mount(
      createElement(OneTimeChecksPanel, {
        teamId: 'team',
        userId: 'u-1',
        conversations: [{ sessionId: 'task-1', title: 'Task' }],
        onOpenConversation: () => {},
      }),
    )
    await confirm()
    assert.deepEqual(attempts, [kind])
    assert.deepEqual(notices(), [
      {
        title: 'Could not change the check',
        description: 'Check your connection and try again.',
      },
    ])
    online = true
    await confirm()
    assert.deepEqual(attempts, [kind, kind])
    assert.deepEqual(notices(), [])
  })
