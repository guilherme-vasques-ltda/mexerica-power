import assert from 'node:assert/strict'

import { afterAll, beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window({ url: 'http://localhost' })

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
for (const key of ['window', ...Object.getOwnPropertyNames(dom)])
  if (key === 'window' || !(key in globalThis) || key === 'navigator' || key === 'Event')
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: key === 'window' ? dom : (Reflect.get(dom, key) as unknown),
    })

const infos: string[][] = []

mock.module('../../components/ui/toast', () => ({
  toast: { info: (...text: string[]) => infos.push(text) },
}))

const { leaveStorageAccount, setStorageAccount } = await import('../../app/accountStorage')
const { leftDrafts } = await import('./leftDrafts')
const { useLeftDraftsWarning } = await import('./useLeftDraftsWarning')
const { createRoot } = await import('react-dom/client')

function Guard() {
  useLeftDraftsWarning()

  return null
}

const host = dom.document.createElement('div')

dom.document.body.append(host)
const root = createRoot(host as unknown as HTMLElement)

await act(() => root.render(createElement(Guard)))
afterAll(() => act(() => root.unmount()))

const keep = (userId: string, id: string, title: string, content = 'typed') =>
  dom.sessionStorage.setItem(
    JSON.stringify(['drive', userId, 'team', id, false]),
    JSON.stringify({ draft: { title, content }, version: 1, conflict: false }),
  )
const refused = () => !dom.dispatchEvent(new dom.Event('beforeunload', { cancelable: true }))
const how = 'Save or discard the pending changes, then try again.'

beforeEach(() => {
  dom.sessionStorage.clear()
  infos.length = 0
  setStorageAccount('ana@server')
})

test('closing with a document left unsaved is refused once, naming it', () => {
  assert.equal(refused(), false)
  keep('ana', 'one', 'Returns policy')
  assert.equal(refused(), true)
  assert.deepEqual(infos, [['Unsaved changes', `Returns policy · ${how}`]])
  assert.equal(refused(), false)
  keep('ana', 'one', 'Returns policy', 'typed again')
  assert.equal(refused(), true)
})

test('what another account left is never named, and still counts as not saved', () => {
  keep('bia', 'two', 'Private plan')
  assert.equal(refused(), false)
  assert.deepEqual(infos, [])
  assert.equal(leftDrafts().length, 1)
})

test('a damaged backup or a window already left never holds the app', () => {
  dom.sessionStorage.setItem('["drive",', '{')
  assert.equal(refused(), false)
  dom.sessionStorage.clear()
  keep('ana', 'three', 'Hours')
  leaveStorageAccount()
  assert.equal(refused(), false)
})
