import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { NoticeSilence, NoticeSilenceRequest } from '../../../shared/mexerica/notice-silence'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const name of Object.getOwnPropertyNames(dom))
  if (!(name in globalThis)) browser[name] = Reflect.get(dom, name)
for (const [name, value] of Object.entries(browser))
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })
dom.localStorage.setItem('nuphos.locale', 'en')

let server: NoticeSilence = { supported: true, silencedUntil: null }
let fail = false
const sent: NoticeSilenceRequest[] = []

Object.assign(dom, {
  api: {
    mexericaNoticeSilence: async (request: NoticeSilenceRequest) => {
      sent.push(request)
      if (fail) throw new Error('offline')
      if (request.type === 'set')
        server = {
          supported: true,
          silencedUntil: request.choice === 'off' ? null : 'manual',
        }

      return server
    },
  },
})
mock.module('../../api', () => ({
  parseAtlasError: (error: unknown) => ({ code: undefined, message: String(error) }),
  decideErrorToast: () => ({ action: 'hide' }),
}))

const { toast } = await import('../../components/ui/toast')
const errors: string[] = []

toast.apiError = ((title: string) => void errors.push(title)) as never
const { queryClient } = await import('../../lib/query/client')
const { NoticeSilenceRow } = await import('./NoticeSilenceRow')
const { createRoot } = await import('react-dom/client')

const settle = (ms = 20) => act(() => new Promise((resolve) => setTimeout(resolve, ms)))
let unmount = () => {}

async function render() {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(<NoticeSilenceRow />))
  await settle()
  unmount = () => {
    act(() => root.unmount())
    container.remove()
  }

  return container
}

const named = (text: string, selector = 'button') =>
  [...dom.document.querySelectorAll(selector)].find((node) =>
    node.textContent?.includes(text),
  ) as unknown as HTMLElement | undefined

async function press(text: string, selector?: string) {
  const target = named(text, selector)

  assert.ok(target, text)
  await act(() => target.click())
  await settle()
}

afterEach(() => {
  unmount()
  queryClient.clear()
  server = { supported: true, silencedUntil: null }
  fail = false
  sent.length = 0
  errors.length = 0
})

test('choosing a time pauses alerts and moves the focus to Resume alerts now', async () => {
  const row = await render()

  await press('Pause alerts')
  await press('2 hours', '[role="menuitem"]')
  const change = sent.at(-1)

  assert.equal(change?.type === 'set' && change.choice, 'two_hours')
  assert.ok(change?.type === 'set' && change.timeZone)
  assert.match(row.textContent ?? '', /Paused until you turn alerts back on/)
  assert.equal(dom.document.activeElement?.textContent, 'Resume alerts now')
  await press('Resume alerts now')
  assert.match(dom.document.activeElement?.textContent ?? '', /Pause alerts/)
  assert.match(dom.document.querySelector('[role="status"]')?.textContent ?? '', /back on/)
})

test('a failed save says so and shows what is still in force', async () => {
  server = { supported: true, silencedUntil: 'manual' }
  const row = await render()

  fail = true
  await press('Resume alerts now')
  assert.deepEqual(errors, ['Could not save the setting'])
  assert.match(row.textContent ?? '', /Paused until/)
})

test('the row turns itself back when the silence ends', async () => {
  server = { supported: true, silencedUntil: new Date(Date.now() + 3_000).toISOString() }
  const row = await render()

  assert.match(row.textContent ?? '', /Paused until/)
  for (let tries = 0; tries < 60 && !named('Pause alerts'); tries++) await settle(100)
  assert.doesNotMatch(row.textContent ?? '', /Paused until/)
  assert.ok(named('Pause alerts'))
})

test('an older server shows nothing, and a failed read offers another try', async () => {
  server = { supported: false }
  assert.equal((await render()).textContent, '')
  unmount()
  queryClient.clear()
  fail = true
  const row = await render()

  assert.match(row.textContent ?? '', /Could not load this setting/)
  fail = false
  server = { supported: true, silencedUntil: null }
  await press('Try again')
  assert.match(row.textContent ?? '', /Pause alerts/)
})
