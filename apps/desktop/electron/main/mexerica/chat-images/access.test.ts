import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AtlasHttpError } from '../../../agent/http.ts'

import { chatImageAccess } from './access.ts'

const scope = { teamId: 'team-fixture', sessionId: 'conversation-a' }
const detail = { ...scope, isOwner: true, readOnly: false }
const account = {
  userId: 'owner-a',
  api: 'https://fixture.invalid',
  token: 'fixture-session',
  epoch: 1,
  signal: new AbortController().signal,
}

test('uses an existing conversation status read with the original account and no new server contract', async () => {
  const read: Parameters<typeof chatImageAccess>[2] = (method, route, body, _timeout, bound) => {
    const url = new URL(route, account.api)

    assert.equal(method, 'GET')
    assert.equal(url.pathname, `/agent/conversations/${scope.sessionId}`)
    assert.equal(url.searchParams.get('teamId'), scope.teamId)
    assert.equal(url.searchParams.get('messages'), 'omit')
    assert.equal(url.searchParams.get('tail'), '1')
    assert.equal(body, undefined)
    assert.equal(bound, account)

    return Promise.resolve(detail)
  }

  assert.equal(await chatImageAccess(account, scope, read), 'allowed')
})

test('another conversation, a reader and an older server without owner metadata fail closed', async () => {
  const invalid = [
    { ...detail, sessionId: 'wrong-session' },
    { ...detail, teamId: 'wrong-team' },
    { ...detail, isOwner: false },
    { ...detail, readOnly: true },
    { ...scope },
    null,
  ]

  for (const reply of invalid)
    assert.equal(await chatImageAccess(account, scope, () => Promise.resolve(reply)), 'denied')
})

test('explicit permission failures deny access; temporary connection failures are distinct', async () => {
  for (const status of [401, 403, 404]) {
    const read = () => Promise.reject(new AtlasHttpError('fixture denial', status))

    assert.equal(await chatImageAccess(account, scope, read), 'denied')
  }
  for (const error of [new Error('fixture timeout'), new AtlasHttpError('fixture outage', 503)]) {
    assert.equal(await chatImageAccess(account, scope, () => Promise.reject(error)), 'unreachable')
  }
})
