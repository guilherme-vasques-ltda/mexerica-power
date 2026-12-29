import { expect, test } from 'bun:test'
import { canResume, readReserve, reserveView, resetFor, runtimeReserve } from './reserve-policy'
import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'
import type { RuntimeQuota } from '@/lib/claude-code-preview/runtime-quota-shape'

const slot = new Date('2026-01-01T13:00:00Z')
const until = new Date('2026-01-01T15:00:00Z')
const held = {
  slot,
  until,
  deadline: new Date('2026-01-01T16:00:00Z'),
  account: 'a',
  runtime: 'r',
  revision: 4,
  fireId: 'f',
}
const quota = {
  available: true,
  fetchedAt: slot.toISOString(),
  windows: [{ usedPercent: 92, resetsAt: until.toISOString() }],
} as RuntimeQuota

test('only the selected reserve with a known current reset delays a read', () => {
  expect(resetFor(quota, 10, slot)).toEqual(until)
  expect(resetFor(quota, 5, slot)).toBe('ready')
  expect(resetFor(quota, 10, until)).toBeNull()
  expect(resetFor({ ...quota, onCredits: true }, 10, slot)).toBeNull()
  expect(resetFor({ ...quota, windows: [] }, 10, slot)).toBeNull()
  expect(
    resetFor({ ...quota, windows: quota.windows.map((w) => ({ ...w, resetsAt: null })) }, 10, slot),
  ).toBeNull()
})
test('balance needs a report time and a matching known account', () => {
  const presence = { online: true, signedIn: true, accountKey: 'a' }
  const runtime = (local: object) => ({ id: 'r', local }) as RuntimeInstance
  const usage = { ...quota, accountKey: 'a' }

  expect(runtimeReserve({ instance: runtime(presence), quota: usage }, 10, slot)).toBeUndefined()
  const instance = runtime({ ...presence, usageAt: usage.fetchedAt })

  expect(runtimeReserve({ instance, quota: usage }, 10, slot)).toEqual({
    account: 'a',
    runtime: 'r',
    reset: until,
  })
  expect(
    runtimeReserve({ instance, quota: { ...usage, accountKey: 'before' } }, 10, slot),
  ).toBeUndefined()
})

test('same account and version, renewed and inside the window', () => {
  const current = { account: 'a', runtime: 'r', revision: 4, reset: 'ready' as const }

  expect(canResume(held, until, current)).toBe(true)
  for (const change of [
    { account: 'b' },
    { runtime: 'b' },
    { revision: 5 },
    { reset: null },
    { reset: until },
  ])
    expect(canResume(held, until, { ...current, ...change })).toBe(false)
  expect(canResume(held, new Date(held.deadline.getTime() + 1), current)).toBe(false)
  expect(canResume(held, slot, current)).toBe(false)
})
test('do not expose account or permit agent opt-in', () => {
  const reserve = { percent: 10, hours: 3 }
  const trigger = {
    reserve,
    reserveWait: held,
    triggerType: 'cron',
    enabled: true,
    targetSessionId: 'a',
    configRevision: 4,
  } as AgentTrigger

  expect(reserveView({ ...trigger, itemJobs: true, requireQuote: true }, true)).toEqual({})
  expect(reserveView(trigger, false)).toEqual({})
  expect(reserveView(trigger, true)).toEqual({ reserve, reserveUntil: until })
  expect(readReserve(reserve, 'owner')).toEqual(reserve)
  expect(() => readReserve(reserve, { userId: 'owner', agentCaller: true })).toThrow()
  expect(() => readReserve({ ...reserve, hours: 10 }, 'owner')).toThrow()
})
