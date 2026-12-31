// Saving a new time through the real calendar page and card, with Google simulated.
import assert from 'node:assert/strict'

import { afterAll, mock, spyOn, test } from 'bun:test'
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
const guest = {
  email: 'bia@example.test',
  self: false,
  organizer: false,
  responseStatus: 'accepted',
}
let guests: (typeof guest)[] = []
let changes: Partial<typeof event> = {}
let missing = false
let whole = true
const shown = () => [{ ...event, attendees: guests, ...changes }]
const writes: { ref: { version?: string }; input: { start?: string } }[] = []
let refuse: (code?: string, status?: number) => void = () => {}
let removed = false
const api: Record<string, unknown> = {
  apiUrlSync: () => 'https://server.test',
  agentListTriggers: async () => [],
  mexericaGoogleCalendarList: async () => ({
    google: { available: true },
    feeds: { available: false },
    feedList: [],
    accounts: removed
      ? []
      : [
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
    events: missing ? [] : shown(),
    sources: [{ kind: 'google', id: 'a', name: 'Work', status: whole ? 'complete' : 'partial' }],
  }),
  mexericaGoogleCalendarDeleteEvent: async () => {
    missing = true
    whole = false
  },
  mexericaGoogleCalendarUpdateEvent: (
    _team: string,
    ref: { version?: string },
    input: { start?: string },
  ) =>
    new Promise((_resolve, reject) => {
      writes.push({ ref, input })
      refuse = (code = 'google_calendar_forbidden', status = 403) =>
        reject(
          new Error(
            `__ATLAS_API_ERROR__${JSON.stringify({
              message: 'no',
              code,
              details: { status },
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
  toast: {
    success: () => undefined,
    error: () => undefined,
    apiError: () => undefined,
    info: () => undefined,
  },
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { AutomationCalendarView } = await import('./AutomationCalendarView')
const { saveStore } = await import('./useSaving')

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

async function mount(teamId: string) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(AutomationCalendarView, {
          teamId,
          userId: 'ana',
          onOpenConversation: () => undefined,
        }),
      ),
    ),
  )
  await pause()

  return async () => {
    await act(async () => root.unmount())
    container.remove()
  }
}

async function moveToTwo() {
  await press(block())
  await press(button('Edit'))
  await type(0, '14:00')
  await type(1, '15:00')
  await press(button('Save'))
  // With guests, the existing notice confirms first.
  if (dom.document.querySelector('[role="alertdialog"]'))
    await press(
      [...dom.document.querySelectorAll('[role="alertdialog"] button')].find(
        (node) => node.textContent === 'Save',
      ) as unknown as { click: () => void },
    )
  // The dialog leaves with its exit transition, without waiting for Google.
  await act(async () => new Promise((resolve) => setTimeout(resolve, 300)))

  assert.ok(!dialog())
}

test('the dialog closes on save, the block says so, and a refusal can be recovered', async () => {
  const unmount = await mount('team')

  await moveToTwo()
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
  await unmount()
})

const confirmations = () => dom.document.querySelectorAll('[role="alertdialog"]')

test('Try again that notifies guests asks the existing confirmation, once', async () => {
  guests = [guest]
  await queryClient.invalidateQueries()
  const unmount = await mount('guests')

  await moveToTwo()
  await act(async () => refuse())
  await pause()
  await press(block('Not saved'))
  const before = writes.length

  await press(button('Try again'))
  assert.equal(writes.length, before)
  assert.equal(confirmations().length, 1)
  assert.match(confirmations()[0].textContent ?? '', /Save and notify the guests\?/u)
  await press(
    [...confirmations()[0].querySelectorAll('button')].find(
      (node) => node.textContent === 'Save',
    ) as unknown as { click: () => void },
  )
  await act(async () => new Promise((resolve) => setTimeout(resolve, 300)))
  assert.equal(writes.length, before + 1)
  assert.equal(confirmations().length, 0)
  await unmount()
  guests = []
})

test('a removed account takes its change off the screen without the clean-up', async () => {
  const unmount = await mount('removed')
  // The effect that forgets the change is held, so only what the screen draws counts.
  const forget = spyOn(saveStore, 'keepAccounts').mockImplementation(() => {})

  await moveToTwo()
  assert.ok(block('Saving…'))
  removed = true
  await act(async () => void queryClient.invalidateQueries())
  await pause()
  assert.equal(saveStore.entries({ teamId: 'removed', userId: 'ana' }).size, 1)
  assert.ok(!block())
  forget.mockRestore()
  await unmount()
  removed = false
})

const scope = (teamId: string) => ({ teamId, userId: 'ana' })
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 300)))
const focused = () => dom.document.activeElement as unknown as HTMLElement

test('a reading while the editor is open changes neither the form nor its version', async () => {
  const unmount = await mount('frozen')

  await press(block())
  await press(button('Edit'))
  await type(0, '14:00')
  await type(1, '15:00')
  changes = { version: 'v2', start: at(8), end: at(9), title: 'Review moved' }
  await act(async () => void queryClient.invalidateQueries())
  await pause()
  assert.ok(dialog())
  const before = writes.length

  await press(button('Save'))
  await settle()
  assert.equal(writes.length, before + 1)
  assert.equal(writes.at(-1)!.ref.version, 'v1')
  assert.equal((writes.at(-1)!.input as { title?: string }).title, undefined)
  changes = {}
  await unmount()
})

test('the card says everything that was asked', async () => {
  guests = [guest]
  changes = { location: 'Room 1' } as never
  await act(async () => void queryClient.invalidateQueries())
  const unmount = await mount('asked')

  await act(async () => {
    void saveStore.save(
      scope('asked'),
      { ...shown()[0] },
      {
        title: 'Review, part two',
        location: '',
        attendees: ['caio@example.test'],
        description: 'Bring the numbers',
      },
    )
  })
  await act(async () => refuse())
  await pause()
  await press(block('Not saved'))
  const text = dialog()!.textContent ?? ''

  for (const line of [
    'Title: Review, part two',
    'Location removed',
    'Guests added: caio@example.test',
    'Guests removed: bia@example.test',
    'Description: Bring the numbers',
    'Trying again replaces the description on Google.',
  ])
    assert.ok(text.includes(line), line)
  await press(button('Discard'))
  await unmount()
  guests = []
  changes = {}
})

test('after saving, the focus follows the event, or goes to the period title', async () => {
  await act(async () => void queryClient.invalidateQueries())
  const unmount = await mount('focus')

  await moveToTwo()
  await settle()
  assert.match(focused().getAttribute('aria-label') ?? '', /Saving…/u)
  await act(async () => refuse())
  await pause()
  saveStore.discard(scope('focus'), ['a', 'c', 'e'].join('\n'))
  await pause()

  await press(block())
  await press(button('Edit'))
  const native = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!

  for (const field of dialog()!.querySelectorAll('input[type="date"]'))
    await act(async () => {
      native.set!.call(field, '2031-03-03')
      field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })
  await press(button('Save'))
  await settle()
  assert.ok(focused().hasAttribute('data-period-title'))
  await unmount()
})

test('the changed card does not say the change was lost', async () => {
  await act(async () => void queryClient.invalidateQueries())
  const unmount = await mount('elsewhere')

  await moveToTwo()
  changes = { version: 'v3', start: at(8), end: at(9) }
  await act(async () => refuse('google_calendar_event_changed', 409))
  await pause()
  await press(block('Changed'))
  const text = dialog()!.textContent ?? ''

  assert.ok(
    text.includes('This event changed somewhere else. The time on Google is the one that counts.'),
  )
  assert.ok(!text.includes('not saved'))
  await press(button('Discard'))
  changes = {}
  await unmount()
})

test('the focus follows a refusal, a change and a discard, and is never taken back', async () => {
  const unmount = await mount('follows')
  const label = () => focused().getAttribute('aria-label') ?? ''

  await moveToTwo()
  await settle()
  assert.match(label(), /14:00.*Saving…/u)
  await act(async () => refuse())
  await settle()
  assert.match(label(), /10:00.*Not saved/u)

  // Discarding from the card leaves the focus on the event.
  await press(block('Not saved'))
  await press(button('Discard'))
  await settle()
  assert.match(label(), /10:00/u)
  assert.doesNotMatch(label(), /Not saved/u)

  // Changed elsewhere moves the block to Google's time.
  await moveToTwo()
  await settle()
  changes = { version: 'v3', start: at(8), end: at(9) }
  await act(async () => refuse('google_calendar_event_changed', 409))
  await settle()
  assert.match(label(), /08:00.*Changed/u)
  saveStore.discard(scope('follows'), ['a', 'c', 'e'].join('\n'))
  changes = {}
  await act(async () => void queryClient.invalidateQueries())
  await settle()

  // Someone who moved on is left where they are.
  await moveToTwo()
  await settle()
  const elsewhere = button('Today')!

  await act(async () => elsewhere.focus())
  await act(async () => refuse())
  await settle()
  assert.equal(focused().textContent, 'Today')
  saveStore.discard(scope('follows'), ['a', 'c', 'e'].join('\n'))
  await unmount()
})

test('a later reading without a refused event takes it off the grid', async () => {
  const unmount = await mount('vanished')

  await moveToTwo()
  await act(async () => refuse())
  await settle()
  missing = true
  await act(async () => void queryClient.invalidateQueries())
  await settle()
  assert.equal(block(), undefined)
  missing = false
  await unmount()
})

test('deleting an event leaves nothing of its change on the grid', async () => {
  const unmount = await mount('deleted')

  await moveToTwo()
  changes = { version: 'v3', start: at(8), end: at(9) }
  await act(async () => refuse('google_calendar_event_changed', 409))
  await settle()
  await press(block('Changed'))
  await press(button('Delete'))
  // The confirmation is the last button with this name.
  await press(buttons().findLast((node) => node.textContent === 'Delete'))
  await settle()
  assert.equal(block(), undefined)
  missing = false
  whole = true
  changes = {}
  await unmount()
})
