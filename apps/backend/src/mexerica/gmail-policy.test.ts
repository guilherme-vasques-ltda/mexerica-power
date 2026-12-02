import { expect, test } from 'bun:test'

import {
  gmailAccountId,
  gmailNameKey,
  legacyGmailId,
  normalizeGmailName,
  requireGmailAccount,
} from './gmail-policy'

const primary = 'primary'
const secondary = 'secondary'
const grant = { ids: [primary, secondary], activeId: primary }

test('only the pinned account is usable, even when a second account is authorized', () => {
  expect(requireGmailAccount(grant, true, secondary)).toBe(primary)
  expect(requireGmailAccount(grant, true, secondary, primary)).toBe(primary)
  expect(() => requireGmailAccount(grant, true, secondary, secondary)).toThrow('not selected')
})

test('disabling the active account cannot activate another grant or the legacy account', () => {
  expect(gmailAccountId({ ids: [secondary], activeId: null }, true, secondary)).toBeNull()
  expect(gmailAccountId({ ids: [secondary], activeId: primary }, true, secondary)).toBeNull()
})

test('only eligible old bots retain their originally connected account', () => {
  const frozen = { accountId: primary, frozenAt: new Date(10) }

  expect(legacyGmailId(frozen, new Date(9))).toBe(primary)
  expect(legacyGmailId(frozen, new Date(10))).toBeNull()
  expect(legacyGmailId({ ...frozen, accountId: null }, new Date(9))).toBeNull()
  expect(gmailAccountId(undefined, false, primary)).toBeNull()
})

test('renames normalize space, case and Unicode but reject hidden control characters', () => {
  expect(normalizeGmailName('  E\u0301quipe   A  ')).toBe('Équipe A')
  expect(gmailNameKey('Équipe A')).toBe(gmailNameKey('équipe a'))
  expect(() => normalizeGmailName('Conta\u202e A')).toThrow('control')
  expect(() => normalizeGmailName(' ')).toThrow('1–64')
  expect(() => normalizeGmailName('A'.repeat(65))).toThrow('1–64')
})
