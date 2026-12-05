import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  chatSettingsReady,
  parseChatSettingsCapabilities,
  parseChatSettingsCard,
  parseSettingProposal,
} from './contract.ts'

const ID = '6b140ad20bb2753991bd2a6e'

test('only a server that announces the card gets it; an older one keeps the plain question', () => {
  assert.equal(chatSettingsReady(parseChatSettingsCapabilities({ chatSettings: 1 })), true)
  assert.equal(chatSettingsReady(parseChatSettingsCapabilities({ chatSettings: 2 })), true)
  assert.equal(chatSettingsReady(parseChatSettingsCapabilities({})), false)
  assert.equal(chatSettingsReady(parseChatSettingsCapabilities({ chatSettings: '1' })), false)
  assert.equal(chatSettingsReady(parseChatSettingsCapabilities(null)), false)
  assert.equal(chatSettingsReady(undefined), false)
})

test('the card is read as the server writes it; any other shape is a plain question', () => {
  const ask = (mexericaSettings: unknown, category = 'preference') => ({
    category,
    mexericaSettings,
  })

  assert.deepEqual(parseChatSettingsCard(ask({ proposalId: ID })), { proposalId: ID })
  assert.equal(parseChatSettingsCard(ask({ proposalId: ID }, 'integration')), null)
  assert.equal(parseChatSettingsCard(ask({ proposalId: 'not-an-id' })), null)
  assert.equal(parseChatSettingsCard(ask({ proposalId: ID, value: 'x' })), null)
  assert.equal(parseChatSettingsCard(ask([ID])), null)
  assert.equal(parseChatSettingsCard(ask(undefined)), null)
})

test('a proposal is read as the server shows it, extra fields ignored, anything broken refused', () => {
  const body = {
    id: ID,
    sessionId: 'chat',
    setting: 'bot.name',
    label: 'Bot name',
    target: 'Writer',
    before: 'Writer',
    after: 'Editor',
    status: 'done',
    expiresAt: '2026-12-05T13:10:00.000Z',
    result: { status: 200 },
    answered: true,
  }

  assert.deepEqual(parseSettingProposal(body), {
    id: ID,
    sessionId: 'chat',
    setting: 'bot.name',
    label: 'Bot name',
    target: 'Writer',
    before: 'Writer',
    after: 'Editor',
    status: 'done',
    expiresAt: '2026-12-05T13:10:00.000Z',
  })
  assert.throws(() => parseSettingProposal({ ...body, status: 'approved' }))
  assert.throws(() => parseSettingProposal({ ...body, after: 3 }))
  assert.throws(() => parseSettingProposal({ ...body, id: 'x' }))
  assert.throws(() => parseSettingProposal(null))
  assert.throws(() => parseSettingProposal({ ...body, id: `${ID}0` }))
  assert.throws(() => parseSettingProposal({ ...body, expiresAt: 'soon' }))
  assert.equal(parseSettingProposal({ ...body, after: 'x'.repeat(8000) }).after.length, 8000)
  assert.throws(() => parseSettingProposal({ ...body, after: 'x'.repeat(8001) }))
  assert.throws(() => parseSettingProposal({ ...body, target: 'x'.repeat(201) }))
})
