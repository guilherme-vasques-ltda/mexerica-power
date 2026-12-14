import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { matchesDevice, matchesReadScope } from './binding.ts'

test('the same device, lifetime and read scope fixtures as the mobile clients', () => {
  const input = JSON.parse(
    readFileSync(new URL('./binding-vectors.json', import.meta.url), 'utf8'),
  ) as {
    expected: {
      deviceId: string
      enrolled: boolean
      ownKey: boolean
      unlocked: boolean
      ttl: number | null
      approved: string[]
      granted: string[]
    }
    cases: { change: Record<string, unknown>; allowed: boolean }[]
  }

  for (const { change, allowed } of input.cases) {
    const row = { ...input.expected, ...change }
    const local = Buffer.alloc(32, 1)
    const current = matchesDevice(
      input.expected.deviceId,
      local,
      row.deviceId,
      row.ownKey ? local : Buffer.alloc(32, 2),
      row.enrolled,
      row.unlocked,
    )

    assert.equal(current && matchesReadScope(row.approved, row.granted, row.ttl), allowed)
  }
  assert.equal(matchesDevice('a', Buffer.alloc(0), 'a', Buffer.alloc(0), true, true), false)
})
