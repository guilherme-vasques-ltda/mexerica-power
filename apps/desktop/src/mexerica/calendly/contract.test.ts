import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  calendlyError,
  parseCalendlyAccount,
  parseCalendlyNotices,
  parseCalendlyState,
} from '../../../shared/mexerica/calendly.ts'

const account = {
  id: 'a1',
  name: 'Calendly',
  calendlyName: 'Ana Exemplo',
  email: 'ana@example.com',
  tokenTail: 'x9Z1',
  status: 'active',
  missingScopes: [],
  orgAdmin: null,
  bots: [{ botId: 'b1', effects: ['read', 'create'] }],
  createdAt: '2026-12-19T00:00:00.000Z',
}

test('the server’s Calendly list is read as sent, and an unknown shape is refused', () => {
  const state = parseCalendlyState({
    version: 1,
    available: true,
    scopes: ['users:read'],
    accounts: [account],
  })

  assert.deepEqual(state?.accounts[0], { ...account, notices: null })
  assert.equal(parseCalendlyState({ version: 2, available: true, scopes: [], accounts: [] }), null)
  assert.equal(parseCalendlyAccount({ ...account, status: 'closing' }), null)
  assert.equal(
    parseCalendlyAccount({ ...account, bots: [{ botId: 'b1', effects: ['all'] }] }),
    null,
  )
  assert.equal(parseCalendlyAccount({ ...account, orgAdmin: 'yes' }), null)
})

test('the app never receives the key: only its last characters are part of the contract', () => {
  const parsed = parseCalendlyAccount({ ...account, key: 'secret-value' })

  assert.ok(parsed)
  assert.equal('key' in parsed, false)
  assert.equal('token' in parsed, false)
})

test('the server’s error codes become reasons the app explains', () => {
  assert.equal(calendlyError('calendly_key_invalid'), 'key_invalid')
  assert.equal(calendlyError('calendly_missing_permission'), 'missing_permission')
  assert.equal(calendlyError('calendly_too_many'), 'too_many')
  assert.equal(calendlyError('toString'), 'failed')
  assert.equal(calendlyError(undefined), 'failed')
})

test('booking notices are read when the server sends them, and hidden on an older one', () => {
  const switches = { booked: true, canceled: false, rescheduled: true }

  assert.deepEqual(
    parseCalendlyAccount({ ...account, notices: { state: 'on', switches } })?.notices,
    {
      state: 'on',
      switches,
    },
  )
  assert.equal(parseCalendlyAccount(account)?.notices, null)
  assert.equal(
    parseCalendlyAccount({ ...account, notices: { state: 'maybe', switches } })?.notices,
    null,
  )
  assert.equal(
    parseCalendlyAccount({ ...account, notices: { state: 'on', switches: { booked: true } } })
      ?.notices,
    null,
  )
})

test('the notices the computer shows are read as sent; a malformed one is skipped', () => {
  const notice = {
    id: 'n1',
    teamId: 't1',
    accountId: 'a1',
    kind: 'rescheduled',
    guest: 'Ana',
    eventName: 'Conversa de 30 min',
    start: '2026-12-23T15:00:00.000Z',
    previousStart: '2026-12-22T13:00:00.000Z',
    timezone: 'America/Sao_Paulo',
  }

  assert.deepEqual(parseCalendlyNotices({ notices: [notice, { ...notice, kind: 'other' }] }), [
    notice,
  ])
  assert.deepEqual(parseCalendlyNotices({}), [])
  assert.deepEqual(parseCalendlyNotices(null), [])
})
