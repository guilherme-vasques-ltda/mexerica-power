import assert from 'node:assert/strict'
import { test } from 'node:test'

import { PageAccessError, pageAccess, turnedAway } from '../shared/mexerica/page-access.ts'

import { API_ORIGIN } from './api-origin.ts'
import { pageFetch } from './page-fetch.ts'

Object.assign(globalThis, { localStorage: { getItem: () => null } })

const answering = (answer: Partial<Response>) => {
  const seen: [unknown, RequestInit | undefined][] = []
  const call = pageFetch(async (input, init) => {
    seen.push([input, init])

    return { headers: new Headers(), status: 200, type: 'basic', body: null, ...answer } as Response
  })

  return { call, seen }
}
const html = new Headers({ 'content-type': 'text/html; charset=UTF-8' })
const json = new Headers({ 'content-type': 'application/json' })

test('a redirect or a refusal page before the server ends the access until a call passes', async () => {
  for (const gate of [
    { type: 'opaqueredirect' as const, status: 0 },
    { status: 401, headers: html },
    { status: 403, headers: html },
  ]) {
    const { call, seen } = answering(gate)

    await assert.rejects(call(`${API_ORIGIN}/teams`, { redirect: 'error' }), (error) =>
      turnedAway(new Error('wrapped', { cause: error })),
    )
    assert.equal(seen[0]![0], '/api/teams')
    assert.equal(seen[0]![1]!.redirect, 'manual')
    assert.ok(pageAccess.ended())
    await answering({}).call(`${API_ORIGIN}/teams`)
    assert.ok(!pageAccess.ended())
  }
})

test('a refusal of the server itself is its answer, except for a message', async () => {
  const refused = { status: 401, headers: json }

  assert.equal((await answering(refused).call(`${API_ORIGIN}/auth/me`)).status, 401)
  await assert.rejects(answering(refused).call(`${API_ORIGIN}/agent/chat`), PageAccessError)
  assert.equal(
    (await answering({ status: 403, headers: json }).call(`${API_ORIGIN}/agent/chat`)).status,
    403,
  )
  assert.ok(!pageAccess.ended())
})

test('another address is left as it is', async () => {
  const { call, seen } = answering({ type: 'opaqueredirect', status: 0 })

  await call('https://files.invalid/a', { redirect: 'manual' })
  assert.equal(seen[0]![0], 'https://files.invalid/a')
  assert.ok(!pageAccess.ended())
})

test('a read refused while the person signs in again is asked once more, a change is not', async () => {
  const sent: string[] = []
  let signIn = () => {}
  let live = false
  const call = pageFetch((input, init) => {
    sent.push(String(input))
    const answer = (status: number) =>
      ({ headers: json, status, type: 'basic', body: null }) as Response

    if (String(input).endsWith('/verify-code'))
      return new Promise((resolve) => {
        signIn = () => {
          live = true
          resolve(answer(200))
        }
      })

    return Promise.resolve(answer(live && init?.method !== 'POST' ? 200 : 401))
  })
  const signingIn = call(`${API_ORIGIN}/auth/email/verify-code`, { method: 'POST' })
  const read = call(`${API_ORIGIN}/auth/me`)
  const change = call(`${API_ORIGIN}/teams`, { method: 'POST' })

  assert.equal((await change).status, 401)
  signIn()
  await signingIn
  assert.equal((await read).status, 200)
  assert.deepEqual(sent, [
    '/api/auth/email/verify-code',
    '/api/auth/me',
    '/api/teams',
    '/api/auth/me',
  ])
  live = false
  assert.equal((await call(`${API_ORIGIN}/auth/me`)).status, 401)
  assert.equal(sent.length, 5)
})
