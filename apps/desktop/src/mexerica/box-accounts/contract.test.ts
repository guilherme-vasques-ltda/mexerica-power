// What the server answers under /teams/:teamId/box-accounts, as the app reads it. The same JSON is
// pinned on the server side (backend box-accounts/routes.mongo.test.ts); an older server answers
// 404 and the card hides, and a newer version is not misread.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  boxAccountsMissing,
  parseBoxAccount,
  parseBoxAccountsState,
} from '../../../shared/mexerica/box-accounts.ts'

import { boxAccountErrorText, limitsText } from './copy.ts'

const limits = { maxRunning: 2, sizes: ['small'], autoStopHours: 8, createsPerDay: 5 }
const account = {
  id: '0b4c7c1e-0000-4000-8000-000000000001',
  provider: 'agent',
  label: 'Team',
  limits,
  createdAt: '2026-12-20T00:00:00.000Z',
}

test('the server state is read only in the shape both sides agree on', () => {
  assert.deepEqual(
    parseBoxAccountsState({
      version: 1,
      providers: [{ id: 'agent', costNotice: 'auto_recharge', usdCap: false }],
      accounts: [account],
    }),
    {
      providers: [{ id: 'agent', costNotice: 'auto_recharge', usdCap: false }],
      accounts: [{ ...account, keyRejected: false }],
    },
  )
  assert.equal(parseBoxAccountsState({ version: 2, providers: [], accounts: [] }), null)
  assert.equal(
    parseBoxAccountsState({ version: 1, providers: [], accounts: [{ ...account, limits: {} }] }),
    null,
  )
})

test('a provider or field the app does not know yet is ignored, not fatal', () => {
  const state = parseBoxAccountsState({
    version: 1,
    providers: [{ id: 'agent', costNotice: 'something_new', usdCap: true, more: 1 }, { nope: 1 }],
    accounts: [{ ...account, keyRejectedAt: '2026-12-20T01:00:00.000Z', extra: true }],
  })

  assert.deepEqual(state?.providers, [{ id: 'agent', costNotice: null, usdCap: true }])
  assert.equal(state?.accounts[0]?.keyRejected, true)
})

test('the key never is part of what the app keeps', () => {
  const parsed = parseBoxAccount({ ...account, apiKey: 'ak_live_0123456789', secret: 'x' })

  assert.ok(parsed)
  assert.equal(JSON.stringify(parsed).includes('ak_live'), false)
  assert.equal('secret' in parsed, false)
})

test('a server from before the accounts answers route not found, which hides the card', () => {
  assert.equal(boxAccountsMissing({ code: 'route_not_found', message: 'Not found' }), true)
  assert.equal(boxAccountsMissing({ code: 'forbidden', message: 'No' }), false)
})

test('the server error codes have words in the app', () => {
  for (const code of [
    'box_account_key_rejected',
    'box_provider_unavailable',
    'box_usd_cap_unsupported',
    'box_accounts_unavailable',
    'box_account_in_use',
    'box_provider_unknown',
  ])
    assert.ok(boxAccountErrorText(code), code)
  assert.equal(boxAccountErrorText('something_else'), null)
})

test('the limits read as one line each, the dollar cap only when set', () => {
  assert.deepEqual(limitsText(limits), [
    'Up to 2 at once · 5 new per day · turns off after 8 h',
    'Sizes: small',
  ])
  assert.equal(limitsText({ ...limits, sizes: [], usdPerDay: 5 }).length, 3)
})
