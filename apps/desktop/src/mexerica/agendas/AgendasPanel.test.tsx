import assert from 'node:assert/strict'

import { onlineManager, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { buildAtlasError } from '../../../electron/atlas/error.ts'
import { AccountChangedError } from '../../../electron/auth-session.ts'
import { backendFailure } from '../../../electron/fetch-error.ts'

import type {
  GoogleCalendarAccount,
  GoogleCalendarState,
} from '../../../shared/mexerica/google-calendar'

const dom = new Window({ url: 'https://chat.test/' })
const changes: unknown[] = []
let failure: Error | undefined
let asked = 0
const fail = () => {
  asked += 1

  return Promise.reject(failure)
}
const calls: Record<string, (...args: never[]) => Promise<unknown>> = {
  mexericaGoogleCalendarCalendars: () =>
    Promise.resolve([
      { id: 'main', name: 'Personal', color: null, primary: true, accessRole: 'owner' },
    ]),
  mexericaGoogleCalendarUpdateAccount: (_teamId, _id, change) => {
    changes.push(change)

    return fail()
  },
  mexericaGoogleCalendarStart: fail,
  mexericaGoogleCalendarAgentStart: fail,
  mexericaGoogleCalendarAgentDisconnect: fail,
  mexericaGoogleCalendarDisconnect: fail,
  mexericaGoogleCalendarAddFeed: fail,
  mexericaGoogleCalendarRenameFeed: fail,
  mexericaGoogleCalendarRemoveFeed: fail,
}
const pending = () =>
  new Promise<never>(() => {
    /* Any other request stays unanswered. */
  })

Object.assign(dom, {
  api: new Proxy({}, { get: (_target, key) => calls[String(key)] ?? pending }),
})
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  Event: dom.Event,
  CustomEvent: dom.CustomEvent,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { toastManager } = await import('../../components/ui/toast')
const { queryClient } = await import('../../lib/query/client')
const { createRoot } = await import('react-dom/client')
const { AgendasPanel } = await import('./AgendasPanel')
const agendas = await import('./use-agendas')
const shown: string[] = []

toastManager.add = (options) => {
  shown.push(`${String(options.title)} / ${String(options.description)}`)

  return ''
}

/** As Electron hands a rejection of the main process to the window. */
const overIpc = (error: unknown) =>
  new Error(`Error invoking remote method 'mexerica:googleCalendar': ${String(error)}`)
const answered = overIpc(buildAtlasError('This name is already in use.', 'name_taken'))
const unanswered = overIpc(backendFailure(new TypeError('fetch failed'), '/calendar', 'abcdefgh-1'))
const state = {
  google: { available: true },
  feeds: { available: false },
  accounts: [
    {
      id: 'a1',
      email: 'ana@example.com',
      label: null,
      status: 'active',
      hiddenCalendarIds: [],
      createdAt: '2026-12-01T00:00:00.000Z',
    },
  ],
  feedList: [],
} as unknown as GoogleCalendarState

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))
let close = () => Promise.resolve()

afterEach(async () => {
  await close()
  queryClient.clear()
  onlineManager.setOnline(true)
  changes.length = 0
  shown.length = 0
  asked = 0
})

async function open() {
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)

  close = async () => {
    await act(async () => root.unmount())
    document.body.innerHTML = ''
  }
  await act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <AgendasPanel teamId="team" state={state} onOpenCalendly={() => undefined} />
      </QueryClientProvider>,
    ),
  )
  await settle()
}

async function press(selector: string) {
  const button = document.querySelector<HTMLElement>(selector)

  assert.ok(button, selector)
  await act(async () => button.click())
  await settle()
}

async function rename() {
  await open()
  await press('[aria-label="Rename ana@example.com"]')
  const field = document.querySelector('input')!

  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, 'Work')
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => {
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
  await settle()
  assert.deepEqual(changes, [{ label: 'Work' }])
}

test('an account that keeps its old name says why in one message', async () => {
  failure = answered
  await rename()
  assert.deepEqual(shown, ['Could not rename connection / This name is already in use.'])
})

test('a rename nothing answered says so in one message too', async () => {
  failure = unanswered
  await rename()
  assert.deepEqual(shown, ['Could not rename connection / Check your connection and try again.'])
})

test('a calendar the Bots keep seeing still says why', async () => {
  failure = answered
  await open()
  await press('[role="switch"]')
  assert.deepEqual(changes, [{ hiddenCalendarIds: ['main'] }])
  assert.deepEqual(shown, ['Could not save / This name is already in use.'])
})

const account = state.accounts[0] satisfies GoogleCalendarAccount
/** Every change of the page: what it is called when it fails, and the press that sends it. */
const actions: [title: string, press: () => () => void][] = [
  ['Could not start the sign-in', () => agendas.useStartGoogleCalendar('team').mutate],
  [
    'Could not start the sign-in',
    () => {
      const { mutate } = agendas.useStartCalendarAgent('team')

      return () => mutate('a1')
    },
  ],
  [
    'Could not disconnect',
    () => {
      const { mutate } = agendas.useDisconnectCalendarAgent('team')

      return () => mutate({ id: 'a1', pending: false })
    },
  ],
  [
    'Could not disconnect',
    () => {
      const { mutate } = agendas.useDisconnectGoogleCalendar('team')

      return () => mutate(account)
    },
  ],
  [
    'Could not save',
    () => {
      const { mutate } = agendas.useUpdateGoogleCalendarAccount('team')

      return () => mutate({ id: 'a1', change: { hiddenCalendarIds: ['main'] } })
    },
  ],
  [
    'Could not add the calendar link',
    () => {
      const { mutate } = agendas.useAddFeed('team')

      return () => mutate({ name: 'Holidays', url: 'https://example.com/a.ics' })
    },
  ],
  [
    'Could not rename',
    () => {
      const { mutate } = agendas.useRenameFeed('team')

      return () => mutate({ id: 'f1', name: 'Holidays' })
    },
  ],
  [
    'Could not remove',
    () => {
      const { mutate } = agendas.useRemoveFeed('team')

      return () => mutate('f1')
    },
  ],
]

/** Presses each action alone, on a page of its own, and gives what each one showed. */
async function pressEach(reason: unknown) {
  failure = overIpc(reason)
  const messages: string[][] = []

  for (const [, usePress] of actions) {
    const root = createRoot(document.createElement('div'))
    let send: (() => void) | undefined
    const Page = () => {
      send = usePress()

      return null
    }

    await act(async () => root.render(<Page />))
    shown.length = 0
    await act(async () => send?.())
    await settle()
    messages.push([...shown])
    await act(async () => root.unmount())
  }

  return messages
}
const each = (why: string) => actions.map(([title]) => [`${title} / ${why}`])
const lost = (cause: Error) => backendFailure(cause, '/calendar', 'abcdefgh-1')
const refused = lost(new TypeError('fetch failed'))

test('every change of the calendars nothing answered says so once', async () => {
  assert.deepEqual(await pressEach(refused), each('Check your connection and try again.'))
  const timeout = new DOMException('The operation was aborted due to timeout', 'TimeoutError')

  assert.deepEqual(await pressEach(lost(timeout)), each('Check your connection and try again.'))
  assert.equal(asked, 2 * actions.length)
})

test('an answer without a reason does not blame the connection', async () => {
  for (const answer of [
    buildAtlasError('<html><h1>502 Bad Gateway</h1></html>'),
    buildAtlasError('<html><h1>403 Forbidden</h1></html>'),
    buildAtlasError('Route POST /calendar not found', 'route_not_found'),
  ])
    assert.deepEqual(await pressEach(answer), each('Try again in a moment.'), answer.message)
})

test('with the Wi-Fi off a change says so at once and is not sent later', async () => {
  onlineManager.setOnline(false)
  assert.deepEqual(await pressEach(refused), each('Check your connection and try again.'))
  onlineManager.setOnline(true)
  await settle()
  assert.equal(asked, actions.length)
})

test('the reason of the server wins, once', async () => {
  const reason = 'This calendar is being removed.'

  assert.deepEqual(await pressEach(buildAtlasError(reason, 'calendar_closing')), each(reason))
})

test('a sign-out or a change of account stays quiet', async () => {
  const quiet = actions.map(() => [])

  assert.deepEqual(await pressEach(new AccountChangedError()), quiet)
  assert.deepEqual(await pressEach(new Error('Not signed in')), quiet)
})
