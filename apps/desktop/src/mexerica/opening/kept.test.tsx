import assert from 'node:assert/strict'

import { beforeEach, setSystemTime, test } from 'bun:test'
import { Window } from 'happy-dom'

import type { AtlasTeam } from '../../types'

const dom = new Window()

Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom })
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  writable: true,
  value: dom.localStorage,
})

const { setStorageAccount } = await import('../../app/accountStorage')
const {
  forgetKept,
  keepConsent,
  keepKind,
  keepOnlyAccounts,
  keepTeams,
  keptConsent,
  keptKind,
  keptTeams,
} = await import('./kept')

const NINA = 'nina@https://a.example'
const RUI = 'rui@https://a.example'
const team = { id: 't1', name: 'Pomar', role: 'ADMINISTRATOR', isOwner: true } as AtlasTeam
const held = () =>
  Object.keys(dom.localStorage).filter((k) => k.startsWith('mexerica.kept.')).length
const as = (account: string | null) => setStorageAccount(account)

beforeEach(() => {
  dom.localStorage.clear()
  as(NINA)
  keepConsent('2026-12-19')
  keepTeams([{ ...team, contactEmails: ['nina@example.com'] }])
})

test('an account reads back only its own, and only what opening needs', () => {
  assert.equal(keptConsent(), true)
  assert.deepEqual(keptTeams(), [team])
  assert.ok(!JSON.stringify({ ...dom.localStorage }).includes('nina@example.com'))
  for (const other of [RUI, null]) {
    as(other)
    assert.equal(keptConsent(), false)
    assert.deepEqual(keptTeams(), [])
  }
})

test('a new version of the Terms, or no team left, is not kept', () => {
  keepConsent(null)
  keepTeams([])
  assert.equal(keptConsent(), false)
  assert.deepEqual(keptTeams(), [])
  assert.equal(held(), 0)
})

test('signing out forgets that account, and a sign-out that fails puts it back', () => {
  as(RUI)
  keepConsent('2026-12-19')
  const undo = forgetKept(false)

  assert.equal(keptConsent(), false)
  as(NINA)
  assert.equal(keptConsent(), true)
  as(RUI)
  undo()
  assert.equal(keptConsent(), true)
  forgetKept(true)
  assert.equal(held(), 0)
})

test('an account no longer signed in here is forgotten', () => {
  keepOnlyAccounts([RUI])
  assert.equal(held(), 0)
})

test('an account whose backend is not known keeps nothing', () => {
  as('nina@unlisted')
  keepConsent('2026-12-19')
  assert.equal(keptConsent(), false)
  assert.equal(held(), 2)
})

test('it lasts 14 days, and a clock that went back ends it', () => {
  const day = 24 * 60 * 60 * 1000
  const now = Date.now()

  try {
    setSystemTime(new Date(now + 13 * day))
    assert.equal(keptConsent(), true)
    setSystemTime(new Date(now + 15 * day))
    assert.equal(keptConsent(), false)
    assert.deepEqual(keptTeams(), [])
    setSystemTime(new Date(now - day))
    assert.equal(keptConsent(), false)
  } finally {
    setSystemTime()
  }
})

test('damaged storage opens as if nothing were kept', () => {
  for (const key of Object.keys(dom.localStorage)) dom.localStorage.setItem(key, '{oops')
  assert.deepEqual(keptTeams(), [])
})

test('the kind of the last 30 chats is known, for that account only, until it signs out', () => {
  for (let i = 0; i < 31; i++) keepKind(`c${String(i)}`, i % 2 === 0)
  assert.equal(keptKind('c0'), undefined)
  assert.equal(keptKind('c29'), false)
  assert.equal(keptKind('c30'), true)
  as(RUI)
  assert.equal(keptKind('c30'), undefined)
  as(NINA)
  forgetKept(false)
  assert.equal(keptKind('c30'), undefined)
})
