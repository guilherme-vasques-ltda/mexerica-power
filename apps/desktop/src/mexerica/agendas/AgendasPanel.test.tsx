import assert from 'node:assert/strict'

import { QueryClientProvider } from '@tanstack/react-query'
import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { GoogleCalendarState } from '../../../shared/mexerica/google-calendar'

const dom = new Window({ url: 'https://chat.test/' })
const changes: unknown[] = []
let failure: Error | undefined
const calls: Record<string, (...args: never[]) => Promise<unknown>> = {
  mexericaGoogleCalendarCalendars: () =>
    Promise.resolve([
      { id: 'main', name: 'Personal', color: null, primary: true, accessRole: 'owner' },
    ]),
  mexericaGoogleCalendarUpdateAccount: (_teamId, _id, change) => {
    changes.push(change)

    return Promise.reject(failure)
  },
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
const shown: string[] = []

toastManager.add = (options) => {
  shown.push(`${String(options.title)} / ${String(options.description)}`)

  return ''
}

/** As Electron hands a rejection of the main process to the window. */
const overIpc = (message: string) =>
  new Error(
    `Error invoking remote method 'mexerica:googleCalendarUpdateAccount': Error: ${message}`,
  )
const answered = overIpc(
  '__ATLAS_API_ERROR__{"code":"name_taken","message":"This name is already in use."}',
)
const unanswered = overIpc('Mexerica backend request failed: fetch failed (trace abcdefgh…)')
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
  changes.length = 0
  shown.length = 0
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
