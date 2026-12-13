import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseSecretRequest } from '../../components/agent/panel/connectCardModel.ts'
import { questionPart } from '../../components/agent/panel/openQuestionParts.ts'
import { requestQuestion } from '../../components/agent/panel/replyTarget.ts'

import {
  existingVaultItem,
  vaultIsOn,
  savesToVault,
  vaultSavedReply,
  vaultSaveTarget,
} from './vaultSecretModel.ts'

const call = { category: 'credential', question: 'Your Boat key', secretName: 'BOAT_API_KEY' }

test('a newer server marks the card for the Vault; an older one leaves the file card', () => {
  assert.equal(savesToVault(call, { requestId: 'r', secretDestination: 'vault' }), true)
  assert.equal(savesToVault(call, { requestId: 'r' }), false)
  assert.equal(savesToVault(call, undefined), false)
  assert.equal(savesToVault(call, 'text'), false)
  // An unknown destination is not the Vault either.
  assert.equal(savesToVault(call, { secretDestination: 'elsewhere' }), false)
})

test('an Inbox record keeps the mark through the card it is drawn as', () => {
  const question = requestQuestion({
    id: 'q1',
    question: 'Your Boat key',
    category: 'credential',
    secretName: 'BOAT_API_KEY',
    secretDestination: 'vault',
  })
  const part = questionPart(question)

  assert.equal(savesToVault(part.input, undefined), true)
  assert.equal(parseSecretRequest(part.input)?.name, 'BOAT_API_KEY')
  const older = questionPart(
    requestQuestion({ id: 'q2', question: 'Key', category: 'credential', secretName: 'K' }),
  )

  assert.equal(savesToVault(older.input, undefined), false)
})

test('the reply names the Vault, opens as every saved secret does, and holds no value', () => {
  assert.equal(vaultSavedReply('BOAT_API_KEY'), '🔒 BOAT_API_KEY saved to the Vault')
})

test('a new item is shared with this computer; an existing one keeps its devices and version', () => {
  const status = { thisDeviceId: 'mac', devices: [] }
  const items = [{ name: 'BOAT_API_KEY', updatedAt: '2026-12-01', deviceIds: ['mac', 'phone'] }]

  assert.deepEqual(vaultSaveTarget(status, [], 'BOAT_API_KEY'), {
    deviceIds: ['mac'],
    updatedAt: null,
  })
  assert.deepEqual(vaultSaveTarget(status, items, 'BOAT_API_KEY'), {
    deviceIds: ['mac', 'phone'],
    updatedAt: '2026-12-01',
  })
  assert.equal(vaultSaveTarget({ thisDeviceId: null, devices: [] }, [], 'BOAT_API_KEY'), null)
})

test('a name the Vault already holds is found, so the card warns and offers Replace', () => {
  const item = { name: 'BOAT_API_KEY', updatedAt: '2026-12-01', deviceIds: ['mac', 'phone'] }

  assert.equal(existingVaultItem([item], 'BOAT_API_KEY'), item)
  assert.equal(existingVaultItem([item], 'OTHER_KEY'), undefined)
  assert.equal(existingVaultItem([], 'BOAT_API_KEY'), undefined)
})

test('the card knows the Vault is off on this computer, and waits to know before saying so', () => {
  const device = (state: 'pending' | 'enrolled') => ({
    id: 'mac',
    name: 'Mac',
    state,
    fingerprint: 'F',
  })

  assert.equal(vaultIsOn(undefined), undefined)
  assert.equal(vaultIsOn({ thisDeviceId: null, devices: [] }), false)
  assert.equal(vaultIsOn({ thisDeviceId: 'mac', devices: [device('pending')] }), false)
  assert.equal(vaultIsOn({ thisDeviceId: 'mac', devices: [device('enrolled')] }), true)
  assert.equal(vaultIsOn({ thisDeviceId: 'other', devices: [device('enrolled')] }), false)
})
