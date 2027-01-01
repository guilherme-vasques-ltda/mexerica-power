import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type {
  LocalDictationAction,
  LocalDictationStatus,
} from '../../../shared/mexerica/voice/local-dictation'

const dom = new Window({ url: 'https://app.example.test' })
let status: LocalDictationStatus = { state: 'off' }
const actions: LocalDictationAction[] = []

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  Event: dom.Event,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
Object.assign(dom, {
  api: {
    mexericaLocalDictation: async (action?: LocalDictationAction) => {
      if (action) actions.push(action)
      if (action === 'download') status = { state: 'downloading', bytes: 200e6, done: 50e6 }
      if (action === 'remove') status = { state: 'missing', bytes: 200e6 }

      return status
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { LocalDictationSetting } = await import('./LocalDictationSetting')
const { localDictationOn, saveLocalDictation } = await import('./local-dictation')

const account = 'u1@https://a.example'
let unmount = async () => {}

async function show(next: LocalDictationStatus) {
  status = next
  const host = document.createElement('div')
  const root = createRoot(host)

  document.body.append(host)
  unmount = () => act(async () => root.unmount())
  await act(async () => root.render(<LocalDictationSetting account={account} />))
  await act(async () => new Promise((done) => setTimeout(done, 5)))

  return host
}

const button = (host: HTMLElement, name: string) =>
  [...host.querySelectorAll('button')].find((each) => each.textContent === name)!

afterEach(async () => {
  await unmount()
  queryClient.clear()
  localStorage.clear()
  actions.length = 0
})

test('a version without the engine shows nothing', async () => {
  assert.equal((await show({ state: 'off' })).innerHTML, '')
})

test('a choice kept from a version with the engine can still be turned off', async () => {
  saveLocalDictation(account, true)
  const host = await show({ state: 'off' })

  await act(async () => host.querySelector<HTMLElement>('[role="switch"]')!.click())
  assert.equal(localDictationOn(account), false)
  assert.equal(host.innerHTML, '')
})

test('the download waits for the person, then shows how far it is', async () => {
  const host = await show({ state: 'missing', bytes: 200e6 })

  assert.deepEqual(actions, [])
  assert.equal(host.querySelector('[role="switch"]'), null)
  await act(async () => button(host, 'Download').click())
  await act(async () => new Promise((done) => setTimeout(done, 5)))
  assert.deepEqual(actions, ['download'])
  assert.equal(host.querySelector('[role="progressbar"]')!.getAttribute('aria-valuenow'), '25')
})

test('a failed download says why and offers another try', async () => {
  const host = await show({ state: 'missing', bytes: 200e6, problem: 'space' })

  assert.match(host.querySelector('[role="status"]')!.textContent!, /Free up 200 MB/)
  assert.ok(button(host, 'Try again'))
})

test('the downloaded model is used only once turned on, and removing it turns it off', async () => {
  const host = await show({ state: 'ready', bytes: 200e6 })

  assert.equal(localDictationOn(account), false)
  await act(async () => host.querySelector<HTMLElement>('[role="switch"]')!.click())
  assert.equal(localDictationOn(account), true)
  await act(async () => button(host, 'Remove').click())
  assert.deepEqual(actions, ['remove'])
  assert.equal(localDictationOn(account), false)
})
