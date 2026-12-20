import assert from 'node:assert/strict'
import { test } from 'node:test'

import { canUseChatImages } from './access.ts'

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
  const read: Parameters<typeof canUseChatImages>[2] = (method, route, body, _timeout, bound) => {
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

  assert.equal(await canUseChatImages(account, scope, read), true)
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
    assert.equal(await canUseChatImages(account, scope, () => Promise.resolve(reply)), false)
})
