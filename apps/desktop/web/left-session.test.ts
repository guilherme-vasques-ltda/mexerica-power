import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'

import { API_ORIGIN } from './api-origin.ts'
import { endLeftSession, noteSignOut, signedOut } from './left-session.ts'
import { pageFetch } from './page-fetch.ts'

const notes = new Map<string, string>()
const answers = (...list: Partial<Response>[]) => {
  const calls: string[] = []

  mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${url}`)

    return {
      ok: true,
      status: 204,
      type: 'basic',
      headers: new Headers(),
      body: null,
      ...list.shift(),
    }
  })

  return calls
}
const END = 'DELETE /api/auth/sessions/current'

beforeEach(() => {
  notes.clear()
  Object.assign(globalThis, {
    localStorage: {
      getItem: (key: string) => notes.get(key) ?? null,
      setItem: (key: string, value: string) => notes.set(key, value),
      removeItem: (key: string) => notes.delete(key),
    },
  })
})

test('the browser stays signed out until the server ends the session', async () => {
  noteSignOut()
  const calls = answers(
    { type: 'opaqueredirect', ok: false, status: 0 },
    { ok: false, status: 502 },
  )

  await assert.rejects(endLeftSession())
  await assert.rejects(endLeftSession())
  assert.ok(signedOut())
  await Promise.all([endLeftSession(), endLeftSession()])
  assert.ok(!signedOut())
  assert.deepEqual(calls, [END, END, END])
})

test('no call goes before the session that was left ends', async () => {
  noteSignOut()
  const calls = answers({ type: 'opaqueredirect', ok: false, status: 0 })
  const call = pageFetch((input, init) => fetch(input, init))

  await assert.rejects(call(`${API_ORIGIN}/auth/me`))
  assert.deepEqual(calls, [END])
  await call(`${API_ORIGIN}/auth/me`)
  assert.deepEqual(calls.slice(1), [END, 'GET /api/auth/me'])
})

test('with no room left in the browser, signing out still ends the session', async () => {
  mock.method(localStorage, 'setItem', () => {
    throw new Error('QuotaExceededError')
  })
  const calls = answers({ ok: false, status: 502 })

  noteSignOut()
  await assert.rejects(endLeftSession())
  assert.ok(signedOut())
  await endLeftSession()
  assert.ok(!signedOut())
  assert.deepEqual(calls, [END, END])
})
