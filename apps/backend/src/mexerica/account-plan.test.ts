// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { paidByPlan } from './account-plan'

const reading = (usedPercent = 40, onCredits?: true) => ({
  available: true,
  windows: [{ id: '5h', label: '5-hour', usedPercent, resetsAt: null }],
  ...(onCredits ? { onCredits } : {}),
})
const none = { available: false, windows: [] }
const account = { loggedIn: true }

test('a subscription sign-in is paid by its plan, with or without a usage reading', () => {
  expect(paidByPlan('claude-code', account, reading())).toBe(true)
  expect(paidByPlan('claude-code', account, none)).toBe(true)
  expect(paidByPlan('codex', account, reading(100))).toBe(true)
})

test('a key, and credits used once the plan ran out, charge per use', () => {
  expect(paidByPlan('claude-code', { loggedIn: true, apiKey: true }, none)).toBe(false)
  expect(paidByPlan('codex', { loggedIn: true, apiKey: true }, none)).toBe(false)
  expect(paidByPlan('codex', account, reading(40, true))).toBe(true)
  expect(paidByPlan('codex', account, reading(100, true))).toBe(false)
})

test('an agent that cannot tell a key from a plan is never assumed to be on a plan', () => {
  expect(paidByPlan('grok', account, reading())).toBe(true)
  expect(paidByPlan('grok', account, none)).toBe(false)
  expect(paidByPlan('opencode', account, reading())).toBe(false)
  expect(paidByPlan('claude-code', { loggedIn: null }, reading())).toBe(false)
})
