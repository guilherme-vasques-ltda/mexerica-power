import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parsePersonalInbox } from './personal-inbox-parse.ts'
import { isInboxItemUrl, isInboxSignInUrl } from './personal-inbox.ts'

// Invented accounts and items.
const account = { id: 'a1', source: 'asana', name: 'ana@example.com', coverage: 'complete' }
const item = {
  key: 'a1:1',
  accountId: 'a1',
  source: 'asana',
  reasons: ['assigned', 'something-new'],
  title: 'Conferir o pedido',
  place: 'Compras',
  at: '2026-01-01T10:00:00.000Z',
  version: 1,
  url: 'https://app.asana.com/0/1/1',
  read: false,
}
const body = (over: object) => ({ version: 1, sources: [], accounts: [], items: [], ...over })

test('only Slack and Asana sign-in pages are opened', () => {
  assert.ok(isInboxSignInUrl('https://slack.com/oauth/v2/authorize?x=1'))
  assert.ok(isInboxSignInUrl('https://app.asana.com/-/oauth_authorize'))
  for (const url of [
    'http://slack.com/oauth',
    'https://evil.slack.com.example/oauth',
    'https://team.slack.com/oauth',
    'https://asana.com/oauth',
    'https://user@slack.com/oauth',
    'https://slack.com:8443/oauth',
    'data:text/html,x',
  ])
    assert.equal(isInboxSignInUrl(url), false, url)
  assert.ok(isInboxItemUrl('https://team.slack.com/archives/C1/p1'))
  assert.equal(isInboxItemUrl('https://slack.com.example/x'), false)
})

test('a row the app cannot read leaves its account partial, never complete', () => {
  const read = parsePersonalInbox(
    body({ accounts: [account], items: [item, { ...item, url: 'https://elsewhere.example' }] }),
  )!

  assert.equal(read.items.length, 1)
  assert.deepEqual(read.items[0]!.reasons, ['assigned'])
  assert.equal(read.accounts[0]!.coverage, 'partial')
})

test('the open reply of an item is read, and a server without it leaves none', () => {
  const reply = { operationId: 'operation-000000000001', state: 'unknown' }
  const read = parsePersonalInbox(
    body({
      items: [
        { ...item, reply },
        { ...item, key: 'a1:2' },
      ],
    }),
  )!

  assert.deepEqual(read.items[0]!.reply, reply)
  assert.equal('reply' in read.items[1]!, false)
})

test('an unknown coverage is not complete, and an unknown version is refused', () => {
  const read = parsePersonalInbox(body({ accounts: [{ ...account, coverage: 'most' }] }))!

  assert.equal(read.accounts[0]!.coverage, 'unavailable')
  assert.equal(parsePersonalInbox({ version: 2 }), null)
  assert.equal(parsePersonalInbox(null), null)
})
