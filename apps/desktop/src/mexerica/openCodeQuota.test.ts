import assert from 'node:assert/strict'
import test from 'node:test'

import {
  mostConstrainedWindow,
  quotaSummary,
  quotaWindowLine,
  quotaWindowTone,
} from '../lib/runtimeQuota.ts'

import type { RuntimeQuota } from '../types/runtime.ts'

const now = new Date('2026-12-05T12:00:00Z')

// What the server sends for an OpenCode agent on the OpenCode Go plan (opencode-quota.ts).
const openCode: RuntimeQuota = {
  runtimeId: 'opencode@device-1',
  provider: 'opencode',
  fetchedAt: now.toISOString(),
  available: true,
  plan: 'go',
  windows: [
    { id: 'rolling', label: '5-hour', usedPercent: 42, resetsAt: '2026-12-05T14:00:00.000Z' },
    { id: 'weekly', label: 'Weekly', usedPercent: 93.5, resetsAt: '2026-12-08T00:00:00.000Z' },
    { id: 'monthly', label: 'Monthly', usedPercent: 20, resetsAt: '2027-01-01T00:00:00.000Z' },
  ],
}

test("an OpenCode agent's Go allowance reads like any other agent's usage", () => {
  assert.equal(mostConstrainedWindow(openCode)?.id, 'weekly')
  assert.equal(quotaSummary(openCode), '6% left')
  assert.equal(quotaWindowTone(openCode.windows[1]), 'warning')
  assert.deepEqual(
    openCode.windows.map((window) => quotaWindowLine(window, now).split(' · ')[0]),
    ['5-hour: 58% left', 'Weekly: 6% left', 'Monthly: 80% left'],
  )
})
