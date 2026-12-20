import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  linearError,
  linearKeyId,
  linearKeyValid,
  parseLinearAccount,
  parseLinearStatus,
} from '../../../shared/mexerica/linear.ts'

const capabilities = {
  accounts: true,
  keys: true,
  oauth: true,
  workspace: true,
  grants: true,
  tools: true,
  projectLinks: true,
  links: true,
}

const account = {
  id: 'key:0123456789abcdef01234567',
  source: 'key',
  name: 'Acme',
  linearUser: 'ana@example.com',
  organization: { name: 'Acme', urlKey: 'acme' },
  tokenTail: 'X9z1',
  status: 'active',
  canManage: true,
  bots: [{ botId: 'b1', verbs: ['read', 'create'] }],
  newBots: ['read', 'create', 'edit', 'comment'],
  createdAt: '2026-12-19T00:00:00.000Z',
}

test('the server’s Linear status is read as sent, and an unknown shape is refused', () => {
  const status = parseLinearStatus({
    version: 1,
    enabled: true,
    capabilities,
    accounts: [account],
  })

  assert.deepEqual(status?.accounts[0], account)
  assert.equal(
    parseLinearStatus({
      version: 2,
      enabled: true,
      capabilities,
      accounts: [],
    }),
    null,
  )
  assert.equal(parseLinearAccount({ ...account, status: 'closing' }), null)
  assert.equal(parseLinearAccount({ ...account, source: 'oauth' }), null)
  assert.equal(parseLinearAccount({ ...account, id: 'key:not-hex' }), null)
  assert.equal(parseLinearAccount({ ...account, tokenTail: null }), null)
  assert.equal(parseLinearAccount({ ...account, newBots: ['delete'] }), null)
  assert.equal(parseLinearAccount({ ...account, bots: [{ botId: 'b1', verbs: ['all'] }] }), null)
  assert.equal(parseLinearAccount({ ...account, canManage: 'yes' }), null)
})

test('a personal sign-in and a team workspace never carry a key tail', () => {
  const oauth = {
    ...account,
    id: 'oauth:0123456789abcdef01234567',
    source: 'oauth',
    tokenTail: null,
  }

  assert.deepEqual(parseLinearAccount(oauth), oauth)
  assert.deepEqual(parseLinearAccount({ ...oauth, id: 'workspace:abc', source: 'workspace' }), {
    ...oauth,
    id: 'workspace:abc',
    source: 'workspace',
  })
  assert.equal(parseLinearAccount({ ...oauth, tokenTail: 'X9z1' }), null)
  assert.equal(parseLinearAccount({ ...oauth, id: 'oauth:' }), null)
})

test('the app never receives the key: only its last characters are part of the contract', () => {
  const parsed = parseLinearAccount({ ...account, key: 'lin_api_secret', token: 'secret-value' })

  assert.ok(parsed)
  assert.equal('key' in parsed, false)
  assert.equal('token' in parsed, false)
})

test('key ids, prefixes and tails follow the contract', () => {
  assert.equal(linearKeyId('key:0123456789abcdef01234567'), '0123456789abcdef01234567')
  assert.equal(linearKeyId('plain-id'), 'plain-id')
  assert.equal(linearKeyValid('lin_api_abc'), true)
  assert.equal(linearKeyValid('lin_api_'), true)
  assert.equal(linearKeyValid('pat-abc'), false)
  assert.equal(linearKeyValid(' lin_api_abc'), false)
})

test('the server’s error codes become reasons the app explains', () => {
  assert.equal(linearError('linear_disabled'), 'disabled')
  assert.equal(linearError('linear_key_invalid'), 'key_invalid')
  assert.equal(linearError('linear_unavailable'), 'unavailable')
  assert.equal(linearError('linear_too_many'), 'too_many')
  assert.equal(linearError('linear_not_found'), 'not_found')
  assert.equal(linearError('linear_bot_invalid'), 'bot_invalid')
  assert.equal(linearError('linear_not_allowed'), 'not_allowed')
  assert.equal(linearError('linear_reconnect'), 'reconnect')
  assert.equal(linearError('linear_rate_limited'), 'rate_limited')
  assert.equal(linearError('linear_failed'), 'failed')
  assert.equal(linearError('toString'), 'failed')
  assert.equal(linearError(undefined), 'failed')
})
