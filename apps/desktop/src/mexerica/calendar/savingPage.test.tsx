// Saving a new time through the real calendar page and card, with Google simulated.
import assert from 'node:assert/strict'

import { afterAll, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window({ width: 1280, height: 800 })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
dom.localStorage.setItem('nuphos.locale', 'en')

const { notifyManager, QueryClientProvider } = await import('@tanstack/react-query')

notifyManager.setScheduler(queueMicrotask)

const at = (hour: number) => {
  const day = new Date()

  day.setHours(hour, 0, 0, 0)

  return day.toISOString()
}
const event = {
  id: 'e',
  source: 'google' as const,
  accountId: 'a',
  calendarId: 'c',
  calendarName: 'Team',
  title: 'Review',
  start: at(10),
  end: at(11),
  allDay: false,
  location: null,
  attendees: [],
  recurring: false,
  canEdit: true,
  htmlLink: null,
  version: 'v1',
}
const writes: { ref: { version?: string }; input: { start?: string } }[] = []
let refuse = () => {}
const api: Record<string, unknown> = {
  apiUrlSync: () => 'https://server.test',
  agentListTriggers: async () => [],
  mexericaGoogleCalendarList: async () => ({
    google: { available: true },
    feeds: { available: false },
    feedList: [],
    accounts: [
      {
        id: 'a',
        email: 'ana@example.test',
        label: 'Work',
        status: 'active',
        hiddenCalendarIds: [],
        createdAt: at(0),
      },
    ],
  }),
  mexericaGoogleCalendarEvents: async () => ({
    events: [event],
    sources: [{ kind: 'google', id: 'a', name: 'Work', status: 'complete' }],
  }),
  mexericaGoogleCalendarUpdateEvent: (
    _team: string,
    ref: { version?: string },
    input: { start?: string },
  ) =>
    new Promise((_resolve, reject) => {
      writes.push({ ref, input })
      refuse = () =>
        reject(
          new Error(
            `__ATLAS_API_ERROR__${JSON.stringify({
              message: 'no',
              code: 'google_calendar_forbidden',
              details: { status: 403 },
            })}`,
          ),
        )
    }),
}

Object.assign(dom, {
  api: new Proxy(api, {
    get: (known, key: string) =>
      known[key] ?? (key.startsWith('on') ? () => () => undefined : async () => null),
  }),
})
mock.module('../../components/sidebar/agentSessions', () => ({
  useAgentSessions: () => ({ data: [] }),
}))
mock.module('../../components/ui/toast', () => ({
  toastManager: { close: () => {} },
  toast: { success: () => undefined, error: () => undefined, apiError: () => undefined },
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { AutomationCalendarView } = await import('./AutomationCalendarView')

const pause = () => act(async () => new Promise((resolve) => setTimeout(resolve, 30)))
const buttons = () => [...dom.document.querySelectorAll('button')]
const button = (label: string) => buttons().find((node) => node.textContent === label)
const press = async (target: { click: () => void } | undefined) => {
  assert.ok(target)
  await act(async () => target.click())
  await pause()
}
const block = (state?: string) =>
  buttons().find((node) => {
    const label = node.getAttribute('aria-label') ?? ''

    return label.includes('Review') && (state ? label.includes(state) : true)
  })
const dialog = () => dom.document.querySelector('[role="dialog"]')
const type = async (index: number, value: string) => {
  const field = dialog()!.querySelectorAll('input[type="time"]')[
    index
  ] as unknown as HTMLInputElement
  const native = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!

  await act(async () => {
    native.set!.call(field, value)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
}

afterAll(async () => {
  await queryClient.cancelQueries()
  queryClient.clear()
  await dom.happyDOM.close()
})

test('the dialog closes on save, the block says so, and a refusal can be recovered', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(AutomationCalendarView, {
          teamId: 'team',
          userId: 'ana',
          onOpenConversation: () => undefined,
        }),
      ),
    ),
  )
  await pause()
  await press(block())
  await press(button('Edit'))
  await type(0, '14:00')
  await type(1, '15:00')
  await press(button('Save'))
  // The dialog leaves with its exit transition, without waiting for Google.
  await act(async () => new Promise((resolve) => setTimeout(resolve, 300)))

  assert.ok(!dialog())
  assert.equal(writes.length, 1)
  assert.equal(writes[0].ref.version, 'v1')
  assert.ok(block('Saving…'))
  await press(block('Saving…'))
  assert.equal(button('Edit')?.disabled, true)
  assert.equal(button('Delete')?.disabled, true)

  await act(async () => refuse())
  await pause()
  if (!dialog()) await press(block('Not saved'))
  assert.match(dialog()!.textContent ?? '', /Google did not save your change\./u)
  assert.match(dialog()!.textContent ?? '', /Requested: /u)
  assert.equal(button('Edit')?.disabled, false)
  assert.ok(button('Try again'))

  await press(button('Discard'))
  assert.ok(!block('Not saved'))
  assert.ok(block())
  await act(async () => root.unmount())
})
