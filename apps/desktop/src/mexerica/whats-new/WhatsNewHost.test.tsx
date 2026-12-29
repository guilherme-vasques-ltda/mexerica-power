import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import { RESTART_IDLE_PROBE } from '../../../shared/mexerica/restart-activity'

const dom = new Window()

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
for (const key of ['window', ...Object.getOwnPropertyNames(dom)])
  if (key === 'window' || !(key in globalThis) || key === 'navigator' || key === 'Event')
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: key === 'window' ? dom : (Reflect.get(dom, key) as unknown),
    })

const opened: string[] = []

Reflect.set(dom, 'api', {
  appOpenExternal: (url: string) => {
    opened.push(url)

    return Promise.resolve()
  },
})

const news = (text: string) => ({
  date: '2026-12-29',
  items: [{ kind: 'improved', text: { en: text } }],
})
let failing = false

mock.module('./releases/index.ts', () => ({
  NEWS_VERSIONS: ['1.10.0', '1.9.0', '1.8.0'],
  loadReleaseNews: (version: string) =>
    failing ? Promise.reject(new Error('gone')) : Promise.resolve(news(`**Bots** in ${version}`)),
}))
let focused = true

dom.document.hasFocus = () => focused

const { rememberAccounts } = await import('./seen')
const { openWhatsNew } = await import('./open')
const { WhatsNewHost } = await import('./WhatsNewHost')
const { useRestartProbe } = await import('../desktop-updates/useRestartProbe')
const { createRoot } = await import('react-dom/client')

const KEY = 'mexerica.whats-new.seen-versions'
const body = dom.document.body
let root: ReturnType<typeof createRoot> | null = null

function App() {
  useRestartProbe(true)

  return createElement(WhatsNewHost, { userId: 'ana' })
}

async function start() {
  const host = dom.document.createElement('div')

  body.append(host)
  root = createRoot(host as unknown as HTMLElement)
  await act(() => root?.render(createElement(App)))
}

async function stop() {
  await act(() => root?.unmount())
  root = null
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 3100)))
const dialog = () => dom.document.querySelector('[role="dialog"]')
const button = (label: string) =>
  [...(dialog()?.querySelectorAll('button') ?? [])].find((el) => el.textContent.startsWith(label))
const click = (label: string) =>
  act(async () => {
    const found = button(label)

    assert.ok(found, label)
    found.click()
    await new Promise((resolve) => setTimeout(resolve, 250))
  })
const seen = () => (JSON.parse(dom.localStorage.getItem(KEY) ?? '{}') as Record<string, string>).ana

afterEach(async () => {
  await stop()
  body.replaceChildren()
  dom.localStorage.clear()
  focused = true
  failing = false
})

test('an account already here sees every version it skipped, once', async () => {
  dom.localStorage.setItem(KEY, JSON.stringify({ ana: '1.8.0' }))
  await start()
  assert.equal(dialog(), null)
  await settle()
  assert.match(dialog()?.textContent ?? '', /What's new in Mexerica 1\.10\.0.*1\.9\.0 · /)
  assert.match(dialog()?.textContent ?? '', /Improved: Bots in 1\.9\.0.*1 of 2/)
  await click('See the full notes')
  assert.deepEqual(opened, ['https://docs.mexerica.app/en/changelog'])
  await click('Next')
  assert.match(dialog()?.textContent ?? '', /Bots in 1\.10\.0.*2 of 2/)
  assert.equal(seen(), '1.8.0')
  await click('Close')
  assert.equal(dialog(), null)
  assert.equal(seen(), '1.10.0')
  await stop()
  await start()
  await settle()
  assert.equal(dialog(), null)
}, 15_000)

test('an account from before the record sees the news; one that signs in later does not', async () => {
  rememberAccounts(['ana'])
  await start()
  await settle()
  assert.match(dialog()?.textContent ?? '', /1 of 3/)
  await stop()
  body.replaceChildren()
  dom.localStorage.clear()

  rememberAccounts([])
  await start()
  await settle()
  assert.equal(dialog(), null)
  assert.equal(seen(), '1.10.0')
}, 15_000)

test('it waits for the person to arrive with nothing going on, and never opens empty', async () => {
  dom.localStorage.setItem(KEY, JSON.stringify({ ana: '1.9.0' }))
  const other = dom.document.createElement('div')

  other.setAttribute('role', 'alertdialog')
  body.append(other)
  await start()
  await settle()
  assert.equal(dialog(), null)
  other.remove()
  focused = false
  await act(() => dom.dispatchEvent(new dom.Event('focus')))
  await settle()
  assert.equal(dialog(), null)
  focused = true
  failing = true
  await act(() => dom.dispatchEvent(new dom.Event('focus')))
  await settle()
  assert.equal(dialog(), null)
  assert.equal(seen(), '1.9.0')
  failing = false
  await act(() => dom.dispatchEvent(new dom.Event('focus')))
  await settle()
  assert.ok(dialog())
}, 20_000)

test('open, it does not hold the restart of an update, and opens again after it', async () => {
  dom.localStorage.setItem(KEY, JSON.stringify({ ana: '1.9.0' }))
  await start()
  await settle()
  assert.ok(dialog())
  assert.equal(
    dom.dispatchEvent(new dom.Event(RESTART_IDLE_PROBE, { cancelable: true })),
    false,
    'the page answers that nothing is going on',
  )
  await stop()
  await start()
  await settle()
  assert.ok(dialog())
}, 15_000)

test('the Help menu opens every version at the newest one', async () => {
  dom.localStorage.setItem(KEY, JSON.stringify({ ana: '1.10.0' }))
  await start()
  await act(async () => {
    openWhatsNew()
    await new Promise((resolve) => setTimeout(resolve, 50))
  })
  assert.match(dialog()?.textContent ?? '', /Bots in 1\.10\.0.*3 of 3/)
  await click('Close')
  assert.equal(dialog(), null)
}, 15_000)
