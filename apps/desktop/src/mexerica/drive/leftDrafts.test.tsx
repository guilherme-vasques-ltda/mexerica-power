import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'

const dom = new Window({ url: 'http://localhost' })

// Two windows of the app: one disk, each with its own session.
const first = dom.sessionStorage
const second = new Window({ url: 'http://localhost' }).sessionStorage
const page = {
  sessionStorage: first,
  addEventListener: () => {},
  dispatchEvent: () => true,
}

Object.assign(globalThis, {
  window: page,
  document: dom.document,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
})

const { setStorageAccount } = await import('../../app/accountStorage')
const { signOutLocally } = await import('../../app/signOutLocally')
const { backUp, openWork } = await import('./EditorDraft')
const { dropSignedOutDrafts, signedOut } = await import('./leftDrafts')
const { claimUnsavedText } = await import('../unsaved-text/kept')

type Head = Parameters<typeof openWork>[0]
const head = {
  id: 'doc',
  title: 'Returns',
  folder: '',
  content: 'saved',
  template: false,
  version: 1,
  canEdit: true,
  archived: false,
} as Head
const keyOf = (user: string) => JSON.stringify(['drive', user, 'team', 'doc', false])

/** What opening a page as `user` does to what is kept (startupAuth.ts). */
function enter(user: string, session = first) {
  page.sessionStorage = session
  setStorageAccount(`${user}@fixture`)
  claimUnsavedText(user)
  dropSignedOutDrafts()
}

function type(user: string, content: string) {
  const work = openWork(head, keyOf(user))

  backUp(keyOf(user), { ...work, draft: { ...work.draft, content } })
}

const shown = (user: string) => openWork(head, keyOf(user)).draft.content

beforeEach(() => {
  dom.localStorage.clear()
  first.clear()
  second.clear()
})

test('signing out lets go of the text of a document still open', () => {
  enter('ana')
  type('ana', 'not saved')
  signOutLocally()
  assert.equal(first.length, 0)
  enter('ana')
  assert.equal(shown('ana'), 'saved')
})

test('another account on the same computer never gets the text', () => {
  enter('ana')
  type('ana', 'not saved')
  signOutLocally()
  enter('bia')
  assert.equal(shown('bia'), 'saved')
  assert.doesNotMatch(JSON.stringify([...Array(first.length)].map((_, i) => first.key(i))), /ana/)
})

test('every other window lets go of it too, and none is held open', () => {
  enter('ana', second)
  type('ana', 'not saved')
  enter('ana', first)
  signOutLocally()
  page.sessionStorage = second
  assert.equal(signedOut(), true)
  enter('ana', second)
  assert.equal(signedOut(), false)
  assert.equal(shown('ana'), 'saved')
})

test('a sign-out that fails puts the text back', () => {
  enter('ana')
  type('ana', 'not saved')
  signOutLocally()()
  assert.equal(signedOut(), false)
  assert.equal(shown('ana'), 'not saved')
})

test('a session the server ended keeps the text for its owner', () => {
  enter('ana')
  type('ana', 'not saved')
  signOutLocally(false, true)
  enter('ana')
  assert.equal(shown('ana'), 'not saved')
})

test('the text another account left in this window goes only when all sign out', () => {
  enter('bia')
  type('bia', 'from bia')
  enter('ana')
  signOutLocally()
  enter('bia')
  assert.equal(shown('bia'), 'from bia')
  signOutLocally(true)
  enter('bia')
  assert.equal(shown('bia'), 'saved')
})
