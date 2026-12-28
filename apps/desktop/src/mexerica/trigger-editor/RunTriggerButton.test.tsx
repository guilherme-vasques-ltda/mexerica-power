import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, mock, test } from 'bun:test'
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
  canRunNow: true,
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z',
}
const presses: string[] = []
const shown: { kind: string; title: string; description?: string; action?: () => void }[] = []
let answer: () => Promise<unknown> = async () => ({ ok: true, fired: trigger.name })

mock.module('../../api', () => ({
  api: {
    agentRunTrigger: (_id: string, requestId: string) => {
      presses.push(requestId)

      return answer()
    },
    agentGetTrigger: async () => trigger,
  },
}))
mock.module('../../components/ui/toast', () => ({
  toastManager: { close: () => {} },
  toast: {
    success: (
      title: string,
      description: string,
      opts?: { action?: { label: string; onClick: () => void } },
    ) => shown.push({ kind: 'success', title, description, action: opts?.action?.onClick }),
    error: (title: string, description?: string) =>
      shown.push({ kind: 'error', title, description }),
    apiError: (title: string) => shown.push({ kind: 'apiError', title }),
  },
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
const { RunTriggerButton } = await import('./RunTriggerButton')
const { TriggerEditModal } = await import('./TriggerEditModal')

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
const opened: string[] = []
const run = (patch: Partial<AgentTrigger> = {}) =>
  mount(
    createElement(RunTriggerButton, {
      teamId: 'team',
      trigger: { ...trigger, ...patch },
      onOpenConversation: (id: string) => opened.push(id),
    }),
  )
const buttons = (label: string) =>
  [...dom.document.querySelectorAll('button')].filter((button) => button.textContent === label)
const dialog = () => dom.document.querySelector('[role="alertdialog"]')

async function ask() {
  await act(async () => buttons('Run now')[0]?.click())
  await settle()
}
const confirm = () =>
  [...(dialog()?.querySelectorAll('button') ?? [])].find((b) => b.textContent === 'Run now')

beforeEach(async () => {
  await act(async () => unmount?.())
  unmount = undefined
  dom.document.body.replaceChildren()
  presses.length = 0
  shown.length = 0
  opened.length = 0
  answer = async () => ({ ok: true, fired: trigger.name })
})

test('it asks first, runs once on a double click and offers the conversation', async () => {
  let finish = () => {}

  answer = () =>
    new Promise((resolve) => {
      finish = () => resolve({ ok: true })
    })
  await run()
  await ask()
  assert.deepEqual(presses, [])
  assert.match(dialog()?.textContent ?? '', /runs for real.*next scheduled time does not change/)
  const button = confirm()

  await act(async () => {
    button?.click()
    button?.click()
  })
  await act(async () => button?.click())
  assert.equal(presses.length, 1)
  await act(async () => finish())
  await settle()
  assert.equal(dialog(), null)
  assert.equal(shown[0]?.kind, 'success')
  shown[0]?.action?.()
  assert.deepEqual(opened, ['task-1'])
})

test('a lost answer is shown, and trying again sends the same press', async () => {
  answer = async () => {
    throw new Error('fetch failed')
  }
  await run()
  await ask()
  await act(async () => confirm()?.click())
  await settle()
  assert.deepEqual(
    shown.map(({ kind, title }) => [kind, title]),
    [['apiError', 'Could not run the automation']],
  )
  answer = async () => ({ ok: true, fired: trigger.name, duplicate: true })
  await ask()
  await act(async () => confirm()?.click())
  await settle()
  await ask()
  await act(async () => confirm()?.click())
  await settle()
  assert.equal(presses.length, 3)
  assert.equal(presses[0], presses[1])
  assert.notEqual(presses[1], presses[2], 'after an answer, the next press is a new one')
})

test('the question says when it is paused, uses a test event or stopped halfway last time', async () => {
  await run({
    enabled: false,
    triggerType: 'webhook',
    missedRunAt: '2026-12-01T09:00:00Z',
    runAnomalies: [
      { id: 'a', kind: 'manual', at: '2026-12-01T09:00:00Z', reason: 'cut-off-after-tools' },
    ],
  })
  await ask()
  const text = dialog()?.textContent ?? ''

  assert.match(text, /test event instead of a real one/)
  assert.match(text, /stays paused/)
  assert.match(text, /Check what it did before/)
})

test('only a manager on a server that has it sees the button', async () => {
  for (const patch of [{ canManage: false }, { canRunNow: undefined }]) {
    await run(patch)
    assert.equal(buttons('Run now').length, 0)
  }
})

test('the editor asks to save before running', async () => {
  await mount(
    createElement(TriggerEditModal, { teamId: 'team', triggerId: 'trg-1', onClose: () => {} }),
  )
  assert.equal(buttons('Run now')[0]?.disabled, false)
  const name = dom.document.querySelector('input')

  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set?.call(name, 'New')
    name?.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
  assert.equal(buttons('Run now')[0]?.disabled, true)
  assert.ok(dom.document.body.textContent?.includes('Save before running.'))
})
