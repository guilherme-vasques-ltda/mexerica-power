import { expect, test } from 'bun:test'

import { lowOnUsage } from '@/lib/claude-code-preview/runtime-fallback'
import { fetchRuntimeQuota } from '@/lib/claude-code-preview/runtime-quota'
import { normalizeOpenRouterUsage } from '@/lib/claude-code-preview/runtime-quota-openrouter'
import { usedUp } from '@/lib/claude-code-preview/runtime-quota-shape'

import { normalizeOpenCodeUsage } from './opencode-quota'
import { quotaSpentByTurn } from './opencode-turn-quota'

import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'

// The usage program itself runs on the computer; its tests live with Desktop
// (electron/main/mexerica/opencode-usage.test.ts).
const fetchedAt = '2026-12-05T12:00:00.000Z'
const opencode: RuntimeInstance = {
  id: 'opencode-1',
  provider: 'opencode',
  label: 'OpenCode',
  status: 'active',
  kind: 'local',
  createdAt: fetchedAt,
}

// The OpenCode Go allowance as OpenCode 2.x answers /api/experimental/usage/limits.
const GO = {
  rolling: { percent: 42.04, limited: false, resetsAt: Date.parse('2026-12-05T14:00:00.000Z') },
  weekly: { percent: 10, limited: false, resetsAt: '2026-12-08T00:00:00.000Z' },
  monthly: { percent: 97, limited: true, resetsAt: Date.parse('2027-01-01T00:00:00.000Z') },
}

test('reads the OpenCode Go windows: 5-hour, week and month, a limited one as used up', () => {
  expect(normalizeOpenCodeUsage(opencode, { go: GO }, fetchedAt)).toEqual({
    runtimeId: 'opencode-1',
    provider: 'opencode',
    fetchedAt,
    available: true,
    plan: 'go',
    onCredits: true,
    windows: [
      { id: 'rolling', label: '5-hour', usedPercent: 42, resetsAt: '2026-12-05T14:00:00.000Z' },
      { id: 'weekly', label: 'Weekly', usedPercent: 10, resetsAt: '2026-12-08T00:00:00.000Z' },
      { id: 'monthly', label: 'Monthly', usedPercent: 100, resetsAt: '2027-01-01T00:00:00.000Z' },
    ],
  })
})

test('an OpenCode answer without the Go allowance is not a reading', () => {
  expect(normalizeOpenCodeUsage(opencode, { budgets: [] }, fetchedAt)).toMatchObject({
    available: false,
    reason: 'Unrecognized usage response',
  })
  expect(normalizeOpenCodeUsage(opencode, { go: {} }, fetchedAt)).toMatchObject({
    available: false,
    reason: 'No usage windows reported',
  })
})

test('an OpenCode agent low on its Go allowance moves to the next one before the turn', async () => {
  const local = {
    ...opencode,
    local: { usage: { go: GO }, usageAt: fetchedAt },
  } as RuntimeInstance
  const quota = await fetchRuntimeQuota(local, {})

  expect(quota).toMatchObject({ available: true, plan: 'go' })
  expect(lowOnUsage(quota, Date.parse(fetchedAt))).toBe(true)

  const easy = { ...GO, monthly: { ...GO.monthly, percent: 20, limited: false } }
  const relaxed = normalizeOpenCodeUsage(opencode, { go: easy }, fetchedAt)

  expect(lowOnUsage(relaxed, Date.parse(fetchedAt))).toBe(false)
})

test('an agent on a computer reports its OpenCode Go allowance with its presence', async () => {
  const local = {
    ...opencode,
    local: { usage: { go: GO }, usageAt: fetchedAt },
  } as RuntimeInstance

  expect(await fetchRuntimeQuota(local, {})).toMatchObject({
    available: true,
    windows: [{ id: 'rolling' }, { id: 'weekly' }, { id: 'monthly' }],
  })
})

test('a reset OpenCode cannot date is unknown rather than a failed reading', () => {
  const odd = { rolling: { percent: 5, resetsAt: 9e20 }, weekly: { percent: 5, resetsAt: 'soon' } }

  expect(normalizeOpenCodeUsage(opencode, { go: odd }, fetchedAt).windows).toEqual([
    { id: 'rolling', label: '5-hour', usedPercent: 5, resetsAt: null },
    { id: 'weekly', label: 'Weekly', usedPercent: 5, resetsAt: null },
  ])
})

/** A conversation as the fallback reads its model: the pick it was given before a session. */
const onModel = (model?: string) => ({
  sessionId: 's',
  runtimeId: opencode.id,
  ...(model ? { initialSessionConfig: { model } } : {}),
})

test('a low OpenCode Go allowance moves a turn only off an OpenCode Go model', () => {
  const low = normalizeOpenCodeUsage(opencode, { go: GO }, fetchedAt)
  const now = Date.parse(fetchedAt)

  expect(lowOnUsage(quotaSpentByTurn(low, onModel('opencode-go/glm-5.3')), now)).toBe(true)
  expect(lowOnUsage(quotaSpentByTurn(low, onModel('anthropic/claude-sonnet-5')), now)).toBe(false)
  expect(lowOnUsage(quotaSpentByTurn(low, onModel()), now)).toBe(false)
})

test("other agents' readings count for the turn as before", () => {
  const claude = {
    ...normalizeOpenCodeUsage(opencode, { go: GO }, fetchedAt),
    provider: 'claude-code' as const,
  }

  expect(quotaSpentByTurn(claude, onModel())).toBe(claude)
  expect(quotaSpentByTurn(undefined, onModel())).toBeUndefined()
})

test('a spent OpenCode Go allowance neither passes over an agent a turn would move to nor takes it offline', () => {
  const spent = normalizeOpenCodeUsage(opencode, { go: GO }, fetchedAt)

  // The model a moved conversation runs there is not known yet.
  expect(lowOnUsage(quotaSpentByTurn(spent), Date.parse(fetchedAt))).toBe(false)
  // A Bot on it stays online, and no Go reset is offered as when another provider is back.
  expect(usedUp(spent)).toBeUndefined()
})

test('an OpenRouter key’s reading never moves a turn, even spent', () => {
  const spent = normalizeOpenRouterUsage(
    opencode,
    {
      data: {
        limit: 10,
        limit_remaining: 0,
        free_model_daily_requests: { limit: 50, remaining: 0 },
      },
    },
    fetchedAt,
  )
  const now = Date.parse(fetchedAt)

  expect(spent.windows.every((window) => window.usedPercent === 100)).toBe(true)
  expect(quotaSpentByTurn(spent, onModel('openrouter/some-model'))).toBeUndefined()
  expect(lowOnUsage(spent, now)).toBe(false)
  expect(usedUp(spent)).toBeUndefined()
})
