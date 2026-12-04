import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  gmailAccountsUnavailable,
  keepGmailProvider,
  gmailManagedElsewhere,
  namedGmailAccounts,
} from './gmail-contract.ts'

test('bulk edits to visible credentials can neither drop nor add the separate Gmail provider', () => {
  assert.deepEqual(keepGmailProvider(['linear', 'github'], true), ['linear', 'github', 'gmail'])
  assert.deepEqual(keepGmailProvider([], true), ['gmail'])
  assert.deepEqual(keepGmailProvider(['linear', 'gmail'], false), ['linear'])
})

test('new Desktop treats only a missing route or a disabled capability as a legacy server', () => {
  const failure = (code: string, message: string) =>
    new Error('__ATLAS_API_ERROR__' + JSON.stringify({ code, message }))

  assert.equal(gmailAccountsUnavailable(failure('route_not_found', 'No route')), true)
  assert.equal(
    gmailAccountsUnavailable(
      failure('not_found', 'Route GET /personal-credentials/gmail-accounts/fake not found'),
    ),
    true,
  )
  assert.equal(
    gmailAccountsUnavailable(
      failure('gmail_accounts_disabled', 'Named Gmail accounts are not enabled'),
    ),
    true,
  )
  assert.equal(gmailAccountsUnavailable(failure('not_found', 'Bot not found')), false)
  assert.equal(gmailAccountsUnavailable(failure('forbidden', 'Denied')), false)
  assert.equal(gmailAccountsUnavailable(new Error('Connection refused')), false)
})

test('a legacy payload or unknown capability version leaves the legacy client UI in place', () => {
  assert.equal(namedGmailAccounts({ credentials: [{ provider: 'gmail' }] }), null)
  assert.equal(namedGmailAccounts({ version: 2, accounts: [] }), null)
  assert.equal(namedGmailAccounts(null), null)
})

test('only a validated versioned payload enables named Gmail controls', () => {
  const response = {
    version: 1,
    accounts: [{ id: 'a', login: 'sample@example.test', displayName: 'Gmail 1' }],
    grant: { ids: ['a'], activeId: 'a', revision: 1 },
  }

  assert.deepEqual(namedGmailAccounts(response), response)
  assert.throws(() => namedGmailAccounts({ version: 1 }), /Invalid Gmail accounts/)
  assert.throws(
    () => namedGmailAccounts({ ...response, grant: { ...response.grant, activeId: 'b' } }),
    /Invalid Gmail access/,
  )
})

test('a server that moved Gmail to the generic permissions says so; an older one does not', () => {
  const moved = namedGmailAccounts({ version: 1, managedBy: 'connection-policies', accounts: [] })

  assert.equal(gmailManagedElsewhere(moved), true)
  assert.equal(gmailManagedElsewhere(namedGmailAccounts({ version: 1, accounts: [] })), false)
  assert.equal(gmailManagedElsewhere(undefined), false)
  assert.throws(() => namedGmailAccounts({ version: 1, managedBy: 7, accounts: [] }))
})
