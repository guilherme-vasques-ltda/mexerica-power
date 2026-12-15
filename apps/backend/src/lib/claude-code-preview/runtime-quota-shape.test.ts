// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { usedUp, withSharedQuota } from './runtime-quota-shape'

import type { RuntimeInstance } from './runtime-instances'
import type { RuntimeQuota } from './runtime-quota-shape'

const quota = (runtimeId: string, accountKey?: string): RuntimeQuota => ({
  runtimeId,
  provider: 'claude-code',
  fetchedAt: '2026-11-17T00:00:00.000Z',
  available: true,
  windows: [],
  ...(accountKey ? { accountKey } : {}),
})
const instances = [
  { id: 'a', label: 'Yuanlin (6.25x) in Box' },
  { id: 'b', label: 'Yuanlin (20x) in Box' },
  { id: 'c', label: 'Can in Mac' },
  { id: 'd', label: 'Pan in Box' },
]

test('agents on one account each name the others they share its quota with', () => {
  const [a, b, c, d] = withSharedQuota(
    [quota('a', 'k1'), quota('b', 'k2'), quota('c', 'k1'), quota('d')],
    instances,
  )

  expect(a?.sharesQuotaWith).toEqual([{ runtimeId: 'c', label: 'Can in Mac' }])
  expect(c?.sharesQuotaWith).toEqual([{ runtimeId: 'a', label: 'Yuanlin (6.25x) in Box' }])
  // Alone on its account, or with no account known: nothing to share.
  expect(b?.sharesQuotaWith).toBeUndefined()
  expect(d?.sharesQuotaWith).toBeUndefined()
})

test('an agent on a computer is grouped by the account its presence reported', () => {
  const local = (id: string, accountKey: string) => ({
    id,
    label: id,
    local: { accountKey } as RuntimeInstance['local'],
  })
  const [a, b] = withSharedQuota([quota('a'), quota('b')], [local('a', 'k1'), local('b', 'k1')])

  expect(a?.sharesQuotaWith).toEqual([{ runtimeId: 'b', label: 'b' }])
  expect(b?.sharesQuotaWith).toEqual([{ runtimeId: 'a', label: 'a' }])
})

test('a spent OpenRouter window takes no agent offline; the same window from a provider does', () => {
  const spent = {
    ...quota('a'),
    windows: [
      { id: 'openrouter_budget', label: 'Key budget', usedPercent: 100, resetsAt: null },
      {
        id: 'openrouter_free_daily',
        label: 'Free models · Daily',
        usedPercent: 100,
        resetsAt: '2026-11-18T00:00:00.000Z',
      },
    ],
  }

  expect(usedUp({ ...spent, source: 'openrouter' })).toBeUndefined()
  expect(usedUp(spent)).toEqual({ resetsAt: '2026-11-18T00:00:00.000Z' })
})
