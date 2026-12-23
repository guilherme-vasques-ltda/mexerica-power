import assert from 'node:assert/strict'
import { test } from 'node:test'

import { readStatusRules, revokeStatusRule } from './client.ts'

const rule = { id: '10000000-0000-4000-8000-000000000001', planRef: '00000027', expiresAt: 5 }

test('reads the rules and drops anything malformed', async () => {
  const calls: unknown[][] = []
  const rules = await readStatusRules(
    async (...args) => {
      calls.push(args)

      return { rules: [rule, { id: 1 }, null, { ...rule, expiresAt: 'soon' }] }
    },
    'team',
    'bot',
  )

  assert.deepEqual(rules, [rule])
  assert.deepEqual(calls, [['GET', '/mexerica-plugins/team/plan-status/bot']])
})

test('an older server has no rules, and any other failure is reported', async () => {
  const failing = (status: number) => async () => {
    throw Object.assign(new Error('refused'), { status })
  }

  assert.deepEqual(await readStatusRules(failing(404), 'team', 'bot'), [])
  await assert.rejects(readStatusRules(failing(500), 'team', 'bot'))
})

test('revokes only what the server confirms, and never builds a path from a bad id', async () => {
  assert.equal(
    await revokeStatusRule(async () => ({ revoked: true }), 'team', 'bot', rule.id),
    true,
  )
  assert.equal(await revokeStatusRule(async () => ({}), 'team', 'bot', rule.id), false)
  await assert.rejects(revokeStatusRule(async () => ({ revoked: true }), 'team', 'bot', '../x'))
  await assert.rejects(readStatusRules(async () => ({ rules: [] }), 'team/x', 'bot'))
})
