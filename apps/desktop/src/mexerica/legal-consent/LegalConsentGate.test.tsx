import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { LegalConsentStatus } from '../../../shared/mexerica/legal-consent'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  writable: true,
  value: dom.navigator,
})
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
  configurable: true,
  writable: true,
  value: true,
})

const doc = (accepted: boolean) => ({
  requiredVersion: '2026-12-19',
  version: accepted ? '2026-12-19' : null,
  accepted,
  acceptedAt: null,
  updatedAt: null,
})
const status = (accepted: boolean): LegalConsentStatus => ({
  version: '2026-12-19',
  terms: doc(accepted),
  privacy: doc(accepted),
  allAccepted: accepted,
})

let accepted = true
let offline = false
let changed: () => void = () => undefined
let suspended: boolean[] = []
let refreshes = 0
let keptRows: object[] = []

mock.module('../../lib/query/client', () => ({
  queryClient: {
    invalidateQueries: () => {
      refreshes += 1

      return Promise.resolve()
    },
  },
}))
Object.defineProperty(dom, 'api', {
  configurable: true,
  writable: true,
  value: {
    mexericaLegalConsentRead: () =>
      offline
        ? Promise.reject(new Error('fetch failed'))
        : Promise.resolve({ supported: true, status: status(accepted) }),
    mexericaLegalConsentSave: () => {
      accepted = true

      return Promise.resolve(status(true))
    },
    onMexericaLegalConsentChanged: (listener: () => void) => {
      changed = listener

      return () => undefined
    },
    mexericaKeptChats: (teamId: string) => Promise.resolve(teamId === 't1' ? keptRows : []),
    suspendAppShortcuts: (value: boolean) => suspended.push(value),
  },
})

const { keyBlockedByConsent } = await import('./consentCover')
const { LegalConsentGate } = await import('./LegalConsentGate')
const { setStorageAccount, writeAccountStorage } = await import('../../app/accountStorage')
const { keepTeams } = await import('../opening/kept')
const { createRoot } = await import('react-dom/client')

const body = dom.document.body
const cover = () => body.querySelector('[data-legal-consent-cover]')
const draft = () => body.querySelector('textarea') as unknown as HTMLTextAreaElement

async function open() {
  const host = dom.document.createElement('div')

  body.append(host)
  const root = createRoot(host as unknown as HTMLElement)

  await act(async () =>
    root.render(
      createElement(LegalConsentGate, {
        userId: 'u',
        onLogout: () => undefined,
        children: createElement('textarea'),
      }),
    ),
  )

  return root
}

async function acceptBoth() {
  for (const id of ['terms', 'privacy'])
    await act(async () => {
      ;(body.querySelector(`#legal-consent-${id}`) as unknown as HTMLElement).click()
    })
  await act(async () => {
    ;(
      [...body.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === 'Accept and continue',
      ) as unknown as HTMLElement
    ).click()
  })
}

beforeEach(() => {
  body.innerHTML = ''
  accepted = true
  offline = false
  suspended = []
  refreshes = 0
  keptRows = []
})

test('starting without the acceptance shows only the screen', async () => {
  accepted = false
  const root = await open()

  assert.ok(cover())
  assert.equal(draft(), null)
  await acceptBoth()
  assert.equal(cover(), null)
  assert.ok(draft())
  await act(async () => root.unmount())
})

test('a refusal with the workspace open covers it and keeps what was being written', async () => {
  const root = await open()
  const field = draft()

  field.value = 'half-written message'
  field.focus()
  assert.equal(cover(), null)

  accepted = false
  await act(async () => changed())
  assert.ok(cover())
  assert.equal(draft(), field)
  assert.equal(field.parentElement?.hasAttribute('inert'), true)
  assert.deepEqual(suspended, [true])

  await acceptBoth()
  assert.equal(cover(), null)
  assert.equal(draft(), field)
  assert.equal(field.value, 'half-written message')
  assert.equal(field.parentElement?.hasAttribute('inert'), false)
  assert.equal(dom.document.activeElement, field as unknown)
  assert.deepEqual(suspended, [true, false])
  assert.equal(refreshes, 1)
  await act(async () => root.unmount())
})

test('accepting on another device uncovers the workspace', async () => {
  const root = await open()

  accepted = false
  await act(async () => changed())
  assert.ok(cover())
  accepted = true
  await act(async () => changed())
  assert.equal(cover(), null)
  assert.equal(refreshes, 1)

  accepted = false
  await act(async () => changed())
  accepted = true
  await act(async () => {
    dom.dispatchEvent(new dom.Event('focus'))
  })
  assert.equal(cover(), null)
  await act(async () => root.unmount())
})

test('a failed check over the open workspace can be tried again', async () => {
  const root = await open()

  offline = true
  await act(async () => changed())
  assert.match(cover()?.textContent ?? '', /Try again/)
  assert.ok(draft())
  offline = false
  await act(async () => {
    ;(
      [...body.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === 'Try again',
      ) as unknown as HTMLElement
    ).click()
  })
  assert.equal(cover(), null)
  await act(async () => root.unmount())
})

test('opening without internet says so, and opens by itself when it returns', async () => {
  let onLine = false

  Object.defineProperty(dom.navigator, 'onLine', { configurable: true, get: () => onLine })
  offline = true
  const root = await open()

  assert.match(cover()?.textContent ?? '', /You are offline/)
  assert.equal(draft(), null)

  onLine = true
  await act(async () => {
    dom.dispatchEvent(new dom.Event('online'))
  })
  assert.match(cover()?.textContent ?? '', /Could not reach the server/)

  offline = false
  await act(async () => {
    dom.dispatchEvent(new dom.Event('online'))
  })
  assert.equal(cover(), null)
  assert.ok(draft())
  await act(async () => root.unmount())
})

test('an account that had accepted goes in at once, and a new version covers what it opened', async () => {
  setStorageAccount('u@https://a.example')
  const first = await open()

  await act(async () => first.unmount())
  assert.equal(refreshes, 0)

  const { promise, resolve: answer } = Promise.withResolvers<unknown>()
  const read = window.api.mexericaLegalConsentRead

  window.api.mexericaLegalConsentRead = () => promise as never
  const root = await open()
  const field = draft()

  assert.equal(cover(), null)
  assert.ok(field)
  window.api.mexericaLegalConsentRead = read
  accepted = false
  await act(async () => answer({ supported: true, status: status(false) }))
  assert.ok(cover())
  assert.equal(draft(), field)

  await acceptBoth()
  assert.equal(cover(), null)
  assert.equal(refreshes, 1)
  await act(async () => root.unmount())
  setStorageAccount(null)
  dom.localStorage.clear()
})

test('an account that had accepted, with no Chat kept to read, is told it is offline', async () => {
  let onLine = true

  Object.defineProperty(dom.navigator, 'onLine', { configurable: true, get: () => onLine })
  setStorageAccount('u@https://a.example')
  keepTeams([{ id: 't1', name: 'Pomar' }] as never)
  const first = await open()

  await act(async () => first.unmount())
  onLine = false
  offline = true
  const root = await open()

  assert.match(cover()?.textContent ?? '', /You are offline/)
  onLine = true
  offline = false
  await act(async () => {
    dom.dispatchEvent(new dom.Event('online'))
  })
  assert.equal(cover(), null)
  assert.ok(draft())
  await act(async () => root.unmount())
  setStorageAccount(null)
  dom.localStorage.clear()
})

test('Chats kept of another team do not open one that has none', async () => {
  setStorageAccount('u@https://a.example')
  keepTeams([{ id: 't1' }, { id: 't2' }] as never)
  writeAccountStorage('nuphos.workspace.lastTeamId', 't2')
  keptRows = [{}]
  const first = await open()

  await act(async () => first.unmount())
  offline = true
  const root = await open()

  assert.ok(cover())
  await act(async () => root.unmount())
  setStorageAccount(null)
  dom.localStorage.clear()
})

test('with Chats kept it opens with no internet, and is asked again when it returns', async () => {
  setStorageAccount('u@https://a.example')
  keepTeams([{ id: 't1', name: 'Pomar' }] as never)
  keptRows = [{}]
  const first = await open()

  await act(async () => first.unmount())
  offline = true
  const root = await open()
  const field = draft()

  assert.ok(field)
  assert.equal(cover(), null)
  // Another team, with nothing kept, does not cover what is already open.
  keptRows = []
  await act(async () => {
    dom.dispatchEvent(new dom.Event('online'))
  })
  assert.equal(cover(), null)
  assert.equal(draft(), field)
  keptRows = [{}]
  offline = false
  await act(async () => {
    dom.dispatchEvent(new dom.Event('online'))
  })
  assert.equal(cover(), null)
  assert.equal(draft(), field)
  await act(async () => root.unmount())

  offline = true
  const again = await open()

  assert.ok(draft())
  offline = false
  accepted = false
  await act(async () => {
    dom.dispatchEvent(new dom.Event('online'))
  })
  assert.match(cover()?.textContent ?? '', /Accept and continue/)
  await act(async () => again.unmount())
  setStorageAccount(null)
  dom.localStorage.clear()
})

test('no key reaches the covered workspace, and the dialogs over the screen keep theirs', () => {
  body.innerHTML =
    '<div data-legal-consent-cover><button id="in"></button></div><div role="dialog"><button id="dialog"></button></div>'
  const key = (id: string | null, init: Partial<KeyboardEvent>) =>
    ({
      key: 'a',
      target: id ? body.querySelector(`#${id}`) : body,
      ...init,
    }) as unknown as KeyboardEvent

  assert.equal(keyBlockedByConsent(key(null, {}), false), false)
  assert.equal(keyBlockedByConsent(key(null, {}), true), true)
  assert.equal(keyBlockedByConsent(key('in', { key: ' ' }), true), false)
  assert.equal(keyBlockedByConsent(key('in', { key: 'Escape' }), true), true)
  assert.equal(keyBlockedByConsent(key('in', { ctrlKey: true, key: 'k' }), true), true)
  assert.equal(keyBlockedByConsent(key('dialog', { key: 'Escape' }), true), false)
})
