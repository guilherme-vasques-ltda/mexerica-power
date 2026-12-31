// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { readUsage, sharedWith, USAGE_VALID_MS } from './routing-choice'
import { decideRoute } from './routing-decide'

import type { CandidateQuota, RouteCandidate, RouteDecisionInput } from './routing-decide'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'
import type { RuntimeQuota } from '@/lib/claude-code-preview/runtime-quota-shape'

const now = new Date('2026-12-11T12:00:00Z')
const quota = (over: Partial<RuntimeQuota> = {}): RuntimeQuota => ({
  runtimeId: 'mac',
  provider: 'claude-code',
  fetchedAt: now.toISOString(),
  available: true,
  windows: [
    { id: '5h', label: '5-hour', usedPercent: 41.6, resetsAt: '2026-12-11T17:00:00Z' },
    { id: '7d', label: 'Weekly', usedPercent: 12, resetsAt: null },
  ],
  ...over,
})
const machine = (id: string, label: string): RouteCandidate => ({
  id,
  label,
  provider: 'claude-code',
  kind: 'local',
  agent: 'Claude Code',
  computer: label,
})
const mini = { agent: 'Claude Code', computer: 'Mini' }
const input = (
  over: Partial<RouteDecisionInput>,
  quotas: Record<string, CandidateQuota> = {},
): RouteDecisionInput => ({
  locale: 'pt',
  bot: { name: 'Contratos', runtimeId: 'mac', model: 'sonnet' },
  policy: null,
  step: {},
  candidates: new Map([machine('mac', 'Mac'), machine('mini', 'Mini')].map((c) => [c.id, c])),
  quotaOf: (candidate) => Promise.resolve(quotas[candidate.id] ?? {}),
  ...over,
})

describe('readUsage', () => {
  test('the fullest window of a fresh reading is the used share', () => {
    expect(readUsage(quota(), undefined, now)).toEqual({ usedPercent: 42 })
  })

  test('a missing, old, unavailable or empty reading says nothing', () => {
    const old = new Date(now.getTime() - USAGE_VALID_MS - 1).toISOString()

    for (const reading of [
      undefined,
      quota({ fetchedAt: old }),
      quota({ available: false }),
      quota({ windows: [] }),
    ])
      expect(readUsage(reading, undefined, now)).toEqual({})
  })

  test('a used-up window blocks until it resets, even from an old reading', () => {
    const full = { id: '5h', label: '5-hour', usedPercent: 100, resetsAt: '2026-12-11T17:00:00Z' }
    const reading = quota({ windows: [full], fetchedAt: '2026-12-11T08:00:00Z' })

    expect(readUsage(reading, undefined, now).spent).toEqual({
      resetsAt: '2026-12-11T17:00:00.000Z',
    })
    expect(readUsage(reading, undefined, new Date('2026-12-11T17:01:00Z'))).toEqual({})
  })
})

test('only other AIs on the same account share the limit, by name', () => {
  const instance = (id: string, accountKey?: string) =>
    [
      id,
      {
        id,
        provider: 'claude-code',
        local: { accountKey, deviceLabel: id.toUpperCase() },
      } as RuntimeInstance,
    ] as const
  const instances = new Map([instance('a', 'k1'), instance('b', 'k1'), instance('c', 'k2')])

  expect(sharedWith(instances, 'a', 'k1')).toEqual([
    { agent: 'Claude Code', computer: 'B' },
  ])
  expect(sharedWith(instances, 'a', undefined)).toEqual([])
})

describe('the choice as data', () => {
  test('says who decided: the Bot, the owner rule or the step', async () => {
    const own = await decideRoute(input({}))
    const rule = await decideRoute(input({ policy: { runtimeIds: ['mini', 'mac'] } }))
    const step = await decideRoute(
      input({ policy: { runtimeIds: ['mini', 'mac'] }, step: { runtimeId: 'mac' } }),
    )

    expect(own.choice).toEqual({
      ai: { agent: 'Claude Code', computer: 'Mac' },
      model: 'sonnet',
      why: 'own',
    })
    expect(rule.choice).toMatchObject({ ai: { computer: 'Mini' }, why: 'rule' })
    expect(step.choice).toMatchObject({ ai: { computer: 'Mac' }, why: 'step' })
  })

  test('a fallback names the AI it replaced', async () => {
    const decision = await decideRoute(
      input({ policy: { runtimeIds: ['mini', 'mac'] } }, { mini: { spent: {} } }),
    )

    expect(decision.choice).toMatchObject({
      ai: { computer: 'Mac' },
      why: 'fallback',
      insteadOf: { computer: 'Mini' },
    })
    expect(decision.choice.spentTogether).toBeUndefined()
  })

  test('a shared limit that ran out is told as the reason, with every AI it stopped', async () => {
    const candidates = new Map(
      [machine('mac', 'Mac'), machine('mini', 'Mini'), machine('box', 'Box')].map((c) => [c.id, c]),
    )
    const decision = await decideRoute(
      input(
        { candidates, policy: { runtimeIds: ['mac', 'mini', 'box'] } },
        { mac: { spent: {}, accountKey: 'k' }, mini: { spent: {}, accountKey: 'k' } },
      ),
    )

    expect(decision.choice.ai.computer).toBe('Box')
    expect(decision.choice.spentTogether?.map((ai) => ai.computer)).toEqual(['Mac', 'Mini'])
  })

  test('usage and shared limit are told, never the account', async () => {
    const decision = await decideRoute(
      input({}, { mac: { usedPercent: 42, sharedWith: [mini], accountKey: 'secret' } }),
    )

    expect(decision.choice).toMatchObject({ usedPercent: 42, sharedWith: [mini] })
    expect(decision.parts).toContain('42% do limite usado')
    expect(decision.parts).toContain('limite dividido com Claude Code · Mini')
    expect(JSON.stringify(decision)).not.toContain('secret')
    expect((await decideRoute(input({}))).parts).toContain('uso atual não informado')
  })
})
