import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'

import { setSidebarMode, sidebarMode } from '../components/sidebar/sidebarModeStore'

function storage() {
  const values = new Map<string, string>()

  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  }
}

Object.assign(globalThis, {
  window: globalThis,
  localStorage: storage(),
  sessionStorage: storage(),
})
let active = 'alex'
let listFails = false
let signedOut = false

mock.module('../api', () => ({
  api: {
    bootState: async () => null,
    authStatus: async () => ({ loggedIn: false }),
    authListAccounts: async () => {
      if (listFails) throw new Error('unreadable')
      if (signedOut) return [{ active: false, key: 'kim@fixture' }]

      return [
        { active: true, key: `${active}@fixture` },
        { active: false, key: 'kim@fixture' },
      ]
    },
  },
}))
const keptTerms: (readonly string[])[] = []

mock.module('../mexerica/broadcast-mode/broadcastTermsStore', () => ({
  keepBroadcastTermsOf: (accounts: readonly string[]) => {
    keptTerms.push(accounts)
  },
}))
const keptOpenings: (readonly string[])[] = []

mock.module('../mexerica/opening/kept', () => ({
  keepOnlyAccounts: (accounts: readonly string[]) => {
    keptOpenings.push(accounts)
  },
}))
mock.module('../components/agent/panel/composerDrafts', () => ({ claimComposerDrafts: () => {} }))
mock.module('../lib/analytics', () => ({ identifyUser: () => {} }))
let kept: string[] = []

mock.module('../mexerica/meetings/meetingOwner', () => ({
  returnKeptMeeting: async (id: string) => void kept.push(id),
}))
let putAway = true
let reloads = 0

mock.module('./leaveAccount', () => ({
  reloadForNextAccount: async () => {
    if (putAway) reloads += 1

    return putAway
  },
}))

const { enterAs } = await import('./startupAuth')
const { setStorageAccount } = await import('./accountStorage')

function enter(id: string) {
  active = id

  return enterAs({ id, name: id, username: id, email: id + '@example.test' })
}

/** In a page of its own, as every account opens. */
async function signIn(id: string) {
  setStorageAccount(null)
  await enter(id)
}

test('a second account in the same team lands on Bots even when the first left Tasks open', async () => {
  await signIn('alex')
  setSidebarMode('shared', 1)
  await signIn('sam')
  assert.equal(sidebarMode('shared', 0), 0, 'the second account should open Bots')
  setSidebarMode('shared', 2)
  await signIn('alex')
  assert.equal(sidebarMode('shared', 1), 0, 'switching back should open Bots')
})

test('a page that showed somebody else reloads for the next person, and goes on for the same one', async () => {
  await signIn('alex')
  kept = []
  assert.equal((await enter('alex')).status, 'authenticated')
  assert.equal(reloads, 0)
  assert.equal((await enter('sam')).status, 'anonymous')
  assert.equal(reloads, 1)
  assert.deepEqual(kept, ['alex'])
  // A meeting that could not be put away never keeps the next person out.
  putAway = false
  assert.equal((await enter('sam')).status, 'authenticated')
  assert.equal(reloads, 1)
})

test('with nobody signed in, nothing an account kept stays', async () => {
  const { startupAuth } = await import('./startupAuth')

  signedOut = true
  assert.equal((await startupAuth()).status, 'anonymous')
  signedOut = false
  assert.deepEqual(keptOpenings.at(-1), ['kim@fixture'])
})

test('hidden terms are kept for every account signed in here, and untouched when the list cannot be read', async () => {
  keptTerms.length = 0
  await signIn('alex')
  assert.deepEqual(keptTerms, [['alex@fixture', 'kim@fixture']])
  listFails = true
  await signIn('alex')
  listFails = false
  assert.equal(keptTerms.length, 1)
})
