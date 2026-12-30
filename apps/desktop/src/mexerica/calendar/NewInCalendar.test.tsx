import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, useState } from 'react'

import type { AgentTrigger, CreateAgentTriggerInput } from '../../api/agent-trigger-types'
import type { PickedSlot } from './CalendarSlots'

const sent: CreateAgentTriggerInput[] = []
const shown: { kind: string; title: string; description?: string }[] = []
let answer: () => Promise<unknown>

mock.module('../../api', () => ({
  api: {
    agentCreateTrigger: (input: CreateAgentTriggerInput) => {
      sent.push(input)

      return answer()
    },
  },
}))
mock.module('../../components/ui/toast', () => ({
  toastManager: { close: () => {} },
  toast: {
    success: (title: string, description?: string) =>
      shown.push({ kind: 'success', title, description }),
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
const { CalendarSlots } = await import('./CalendarSlots')
const { NewAutomationDialog } = await import('./NewAutomationDialog')
const { NewInCalendar } = await import('./NewInCalendar')

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)))
const days = [new Date(2026, 11, 21), new Date(2026, 11, 22)]
const hours = [8, 9, 10].map((hour, index) => ({ hour, top: index * 56 }))
const google = {
  accounts: [{ id: 'g1', status: 'active', email: 'ana@example.com' }],
} as unknown as Parameters<typeof NewInCalendar>[0]['google']
let unmount: (() => void) | undefined

function Calendar({ withGoogle, chats }: { withGoogle: boolean; chats: number }) {
  const [picked, setPicked] = useState<PickedSlot>()

  return createElement(
    'div',
    null,
    createElement(CalendarSlots, { days, hours, height: 168, onPick: setPicked }),
    createElement(NewInCalendar, {
      teamId: 'team',
      day: days[0],
      google: withGoogle ? google : null,
      conversations: ['Loja', 'Estoque'].slice(0, chats).map((title, index) => ({
        sessionId: `bot-${String(index + 1)}`,
        title,
        isOwner: true,
        teamId: 'team',
      })),
      picked,
    }),
  )
}

async function mount({ withGoogle = false, chats = 1 } = {}) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } })

  unmount = () => {
    root.unmount()
    client.clear()
  }
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(Calendar, { withGoogle, chats }),
      ),
    ),
  )
  await settle()
}

const slot = (id: string) => dom.document.querySelector<HTMLElement>(`[data-slot="${id}"]`)
const items = () => [...dom.document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
const button = (label: string) =>
  [...dom.document.querySelectorAll('button')].find((row) => row.textContent === label)

async function click(target: { click: () => void } | null | undefined) {
  assert.ok(target)
  await act(async () => target.click())
  await settle()
}

async function write(selector: string, value: string) {
  const field = dom.document.querySelector(selector)

  assert.ok(field)
  const { prototype } = selector === 'textarea' ? dom.HTMLTextAreaElement : dom.HTMLInputElement

  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(field, value)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
}

async function fill() {
  await write('input', 'Resumo')
  await write('textarea', 'Leia os pedidos.')
}

beforeEach(async () => {
  await act(async () => unmount?.())
  unmount = undefined
  dom.document.body.replaceChildren()
  sent.length = 0
  shown.length = 0
  answer = async () => ({ triggerType: 'cron', cronExpression: '0 9 * * 2', timeZone: 'UTC' })
})

test('an empty time offers three repeats, and the event only with a Google account', async () => {
  await mount()
  await click(slot('1-2'))
  assert.equal(items().length, 3)
  assert.match(items()[0].textContent, /^Every week · Tuesday$/)
  await act(async () => unmount?.())
  await mount({ withGoogle: true })
  await click(slot('1-2'))
  assert.equal(items()[3].textContent, 'New event')
  assert.equal(sent.length, 0)
})

test('a double click on Create makes one automation, at the time picked', async () => {
  let finish = () => {}

  answer = () =>
    new Promise((resolve) => {
      finish = () => resolve({ triggerType: 'cron', cronExpression: '30 9 * * 2', timeZone: 'UTC' })
    })
  await mount()
  await click(slot('1-3'))
  await click(items()[0])
  await fill()
  const create = button('Create automation')

  await act(async () => {
    create?.click()
    create?.click()
  })
  assert.equal(sent.length, 1)
  assert.equal(sent[0].cronExpression, '30 9 * * 2')
  assert.equal(sent[0].targetSessionId, 'bot-1')
  await act(async () => finish())
  await settle()
  assert.equal(shown[0]?.title, 'Automation created')
  assert.equal(dom.document.querySelector('textarea'), null)
})

test('a refusal keeps what was written, and trying again sends the same key', async () => {
  answer = async () => {
    throw new Error('fetch failed')
  }
  await mount()
  await click(button('New automation'))
  await fill()
  await click(button('Create automation'))
  assert.equal(shown[0]?.kind, 'apiError')
  assert.equal(dom.document.querySelector('textarea')?.value, 'Leia os pedidos.')
  await click(button('Create automation'))
  assert.equal(sent.length, 2)
  assert.equal(sent[0].dedupeKey, sent[1].dedupeKey)
})

test('with several conversations it waits for the person to choose one', async () => {
  await mount({ chats: 2 })
  await click(button('New automation'))
  await fill()
  await click(button('Create automation'))
  assert.equal(sent.length, 0)
  assert.equal(dom.document.querySelector('[role="alert"]')?.textContent, 'Choose a conversation')
})

async function chooseReadyRoutine(title: string) {
  await click(button('Use a ready-made routine'))
  assert.deepEqual(
    items().map((item) => item.textContent?.trim()),
    ['Payments due today', 'Weekly cash summary'],
  )
  await click(items().find((item) => item.textContent?.trim() === title))
}

test('a ready routine stays paused, saves once on double click and creates anew after success', async () => {
  await mount()
  await chooseReadyRoutine('Weekly cash summary')
  const instructions = dom.document.querySelector('textarea')?.value ?? ''

  assert.match(instructions, /cash flow/)
  await click(button('Save draft'))
  assert.equal(sent.length, 0)
  await click(dom.document.querySelector<HTMLElement>('[role="combobox"]'))
  await click(dom.document.querySelector<HTMLElement>('[role="option"]'))
  const save = button('Save draft')

  await act(async () => {
    save?.click()
    save?.click()
  })
  await settle()
  assert.equal(sent.length, 1)
  assert.deepEqual(
    { ...sent[0], dedupeKey: undefined },
    {
      name: 'Weekly cash summary',
      messageTemplate: instructions,
      targetSessionId: 'bot-1',
      cronExpression: '0 8 * * 1',
      timeZone: 'America/Sao_Paulo',
      triggerType: 'cron',
      enabled: false,
      calendarRoutine: 'resumo-da-semana',
      dedupeKey: undefined,
    },
  )
  assert.equal(shown.at(-1)?.title, 'Draft saved')

  await chooseReadyRoutine('Weekly cash summary')
  await click(dom.document.querySelector<HTMLElement>('[role="combobox"]'))
  await click(dom.document.querySelector<HTMLElement>('[role="option"]'))
  await click(button('Save draft'))
  assert.equal(sent.length, 2)
  assert.notEqual(sent[1].dedupeKey, sent[0].dedupeKey)
})

test('a lost answer keeps the retry key and an enabled result is not called a draft', async () => {
  await mount()
  await chooseReadyRoutine('Payments due today')
  await click(dom.document.querySelector<HTMLElement>('[role="combobox"]'))
  await click(dom.document.querySelector<HTMLElement>('[role="option"]'))
  answer = async () => {
    throw new Error('fetch failed')
  }

  await click(button('Save draft'))
  assert.equal(shown.at(-1)?.kind, 'apiError')
  answer = async () => ({ id: 'existing', enabled: true })
  await click(button('Save draft'))
  assert.equal(sent.length, 2)
  assert.equal(sent[1].dedupeKey, sent[0].dedupeKey)
  assert.equal(shown.at(-1)?.title, 'This automation is already on.')
})

test('a ready routine cannot save without a private destination', async () => {
  await mount({ chats: 0 })
  await chooseReadyRoutine('Payments due today')
  assert.match(dom.document.querySelector('textarea')?.value ?? '', /bills and receivables/)
  await click(button('Save draft'))
  assert.equal(sent.length, 0)
})

test('a copy preserves the schedule, asks for a destination and opens the saved draft', async () => {
  const container = dom.document.createElement('div')
  const saved: string[] = []
  const source: AgentTrigger = {
    id: 'original',
    name: 'Loja',
    userId: 'owner',
    enabled: true,
    triggerType: 'cron',
    cronExpression: '35 12 * * 3',
    timeZone: 'Europe/Warsaw',
    messageTemplate: 'Leia os pedidos da Loja.',
    configRevision: 8,
    createdAt: '',
    updatedAt: '',
  }

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const client = new QueryClient()

  unmount = () => {
    root.unmount()
    client.clear()
  }
  answer = async () => ({ id: 'copied', enabled: false })
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(NewAutomationDialog, {
          teamId: 'team',
          expression: source.cronExpression!,
          conversations: [{ sessionId: 'destination', title: 'Estoque' }],
          copy: { source, destinationsLoading: false, onSaved: (id) => saved.push(id) },
          onClose: () => {},
        }),
      ),
    ),
  )
  await settle()
  assert.equal(dom.document.querySelector('textarea')?.value, source.messageTemplate)
  await click(button('Save draft'))
  assert.equal(sent.length, 0)
  await click(dom.document.querySelector<HTMLElement>('[role="combobox"]'))
  const option = [...dom.document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (element) => element.textContent?.trim() === 'Estoque',
  )

  await click(option)
  await write('textarea', 'Leia os pedidos do Estoque.')
  await click(button('Save draft'))
  assert.equal(sent[0]?.timeZone, 'Europe/Warsaw')
  assert.equal(sent[0]?.cronExpression, '35 12 * * 3')
  assert.equal(sent[0]?.targetSessionId, 'destination')
  assert.equal(sent[0]?.messageTemplate, 'Leia os pedidos do Estoque.')
  assert.deepEqual(sent[0]?.copyFrom, { id: 'original', configRevision: 8 })
  assert.deepEqual(saved, ['copied'])
})

test('the empty times are one Tab stop, and the arrows walk through them', async () => {
  await mount()
  const stops = () => [...dom.document.querySelectorAll('[data-slot][tabindex="0"]')]
  const press = (key: string) =>
    act(async () => {
      dom.document.activeElement?.dispatchEvent(
        new dom.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      )
    })

  assert.deepEqual(
    stops().map((row) => row.getAttribute('data-slot')),
    ['0-2'],
  )
  slot('0-2')?.focus()
  await press('ArrowRight')
  await press('ArrowDown')
  assert.equal(dom.document.activeElement?.getAttribute('data-slot'), '1-3')
  await press('ArrowRight')
  assert.equal(dom.document.activeElement?.getAttribute('data-slot'), '1-3')
  assert.equal(stops().length, 1)
})
