import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AgentTrigger, UpdateAgentTriggerInput } from '../../api/agent-trigger-types'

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

let source: Partial<AgentTrigger>
const sent: unknown[] = []
const automation: AgentTrigger = {
  id: 'automation-1',
  userId: 'owner',
  name: 'Orders',
  triggerType: 'composio',
  composio: { credentialId: 'never-in-preview', event: 'gmail.new_message' },
  canManage: true,
  canRunNow: true,
  enabled: true,
  messageTemplate: 'Read {{trigger.name}} and check this.',
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z',
}

mock.module('../../api', () => ({
  api: {
    agentGetTrigger: async () => ({ ...automation, ...source }),
    agentRunTrigger: () => sent.push('run'),
    agentUpdateTrigger: async (id: string, patch: UpdateAgentTriggerInput) => {
      sent.push({ id, patch })

      return { ...automation, ...patch }
    },
  },
}))

mock.module('../../components/ui/toast', () => ({
  toastManager: { close: () => sent.push('dismiss') },
  toast: {
    error: () => sent.push('error'),
    apiError: () => sent.push('apiError'),
    success: () => sent.push('success'),
  },
}))
const { createRoot } = await import('react-dom/client')
const { TriggerEditModal } = await import('./TriggerEditModal')
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 45)))
let dispose: () => void

async function mount(patch: Partial<AgentTrigger> = {}) {
  source = patch
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } })

  dispose = () => {
    root.unmount()
    client.clear()
  }
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(TriggerEditModal, {
          teamId: 'team',
          triggerId: automation.id,
          onClose: () => sent.push('close'),
        }),
      ),
    ),
  )
  await settle()
}

afterEach(async () => {
  await act(async () => dispose())
  dom.document.body.replaceChildren()
  sent.length = 0
})

function get(label: string, selector = 'button') {
  const node = [...dom.document.querySelectorAll(selector)].find(
    (item) => item.textContent === label,
  )

  assert.ok(node, `Missing ${selector}: ${label}`)

  return node as unknown as HTMLButtonElement
}

async function press(label: string, selector = 'button') {
  await act(async () => get(label, selector).click())
  await settle()
}

test('a field replaces the selection and previews unsaved instructions without starting or saving', async () => {
  await mount()
  const area = dom.document.querySelector('textarea')
  const name = dom.document.querySelector('input')

  assert.ok(area && name)
  assert.equal(get('Save changes').disabled, true)
  await press('View example')
  assert.equal(get('Save changes').disabled, true)
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set?.call(name, 'New')
    name.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
  const start = area.value.indexOf('this')

  area.focus()
  area.setSelectionRange(start, start + 4)
  await press('Insert field')
  await press('Message code', '[role="menuitem"]')
  assert.equal(area.value, 'Read {{trigger.name}} and check {{payload.message_id}}.')
  assert.equal(area.selectionStart, area.value.length - 1)
  assert.equal(area.selectionEnd, area.selectionStart)
  assert.equal(dom.document.activeElement, area)
  assert.ok(dom.document.body.textContent?.includes('Read New and check M-482.'))
  assert.equal(get('Run now').disabled, true)
  assert.ok(!dom.document.body.textContent?.includes('never-in-preview'))
  const select = dom.document.querySelector('[aria-label="Example"]')

  assert.ok(select)
  await act(async () => (select as unknown as HTMLElement).click())
  await settle()
  await press('Several messages together', '[role="option"]')
  assert.equal(dom.document.querySelector('mark')?.textContent, '{{payload.message_id}}')
  assert.ok(dom.document.body.textContent?.includes('Several messages have no single code.'))
  await press('Close preview')
  assert.equal(dom.document.querySelector('mark'), null)
  assert.equal(area.value, 'Read {{trigger.name}} and check {{payload.message_id}}.')
  assert.equal(name.value, 'New')
  assert.deepEqual(sent, [])
})

test('other sources have only common fields and no mail message simulation', async () => {
  await mount({
    composio: { credentialId: 'calendar', event: 'google-calendar.event_created' },
    messageTemplate: 'Check {{payload.message_id}}.',
  })
  await press('View example')
  assert.equal(dom.document.querySelector('[aria-label="Example"]'), null)
  assert.equal(dom.document.querySelector('mark')?.textContent, '{{payload.message_id}}')
  await press('Insert field')
  assert.deepEqual(
    [...dom.document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent),
    ['Automation name', 'Start time'],
  )
  assert.deepEqual(sent, [])
})

test('only explicit save can send the field and it never sends sample values', async () => {
  await mount({ messageTemplate: 'Check .' })
  const area = dom.document.querySelector('textarea')

  assert.ok(area)
  area.focus()
  area.setSelectionRange(6, 6)
  await press('Insert field')
  await press('Message code', '[role="menuitem"]')
  await press('View example')
  assert.ok(dom.document.body.textContent?.includes('Check M-482.'))
  assert.deepEqual(sent, [])
  await press('Save changes')
  assert.deepEqual(sent, [
    { id: automation.id, patch: { messageTemplate: 'Check {{payload.message_id}}.' } },
    'close',
  ])
})
