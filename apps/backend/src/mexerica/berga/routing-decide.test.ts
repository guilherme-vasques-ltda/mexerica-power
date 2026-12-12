import { describe, expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'

import { decideRoute } from './routing-decide'
import { ruleText } from './routing-text'

import type { CandidateQuota, RouteCandidate, RouteDecisionInput } from './routing-decide'

const mac: RouteCandidate = {
  id: 'mac',
  label: 'Mac do Gui',
  provider: 'claude-code',
  kind: 'local',
}
const mac2: RouteCandidate = {
  id: 'mac2',
  label: 'Mac mini',
  provider: 'claude-code',
  kind: 'local',
}
const cloud: RouteCandidate = {
  id: 'cloud',
  label: 'Nuvem',
  provider: 'claude-code',
  kind: 'external',
}
const codex: RouteCandidate = { id: 'codex', label: 'Codex', provider: 'codex', kind: 'local' }

function input(
  over: Partial<RouteDecisionInput> = {},
  quotas: Record<string, CandidateQuota> = {},
) {
  const asked: string[] = []

  return {
    asked,
    value: {
      locale: 'pt',
      bot: { name: 'Contratos', runtimeId: 'cloud', model: 'sonnet' },
      policy: null,
      step: {},
      candidates: new Map([mac, mac2, cloud, codex].map((c) => [c.id, c])),
      quotaOf: (c: RouteCandidate) => {
        asked.push(c.id)

        return Promise.resolve(quotas[c.id] ?? {})
      },
      ...over,
    } satisfies RouteDecisionInput,
  }
}

async function refusal(promise: Promise<unknown>) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  )

  expect(error).toBeInstanceOf(AppError)

  return error as AppError & { details: { reason: string } }
}

describe('decideRoute', () => {
  test('with no rule, the Bot keeps its own machine and model', async () => {
    const { value } = input()
    const decision = await decideRoute(value)

    expect(decision.runtime.id).toBe('cloud')
    expect(decision.model).toBeUndefined()
    expect(decision.parts.join('; ')).toContain('máquina do próprio bot')
    expect(decision.parts.join('; ')).toContain('modelo atual do bot (sonnet)')
  })

  test("the owner's machine rule beats the Bot's own cheaper machine", async () => {
    const { value } = input({ policy: { runtimeIds: ['mac'] } })
    const decision = await decideRoute(value)

    expect(decision.runtime.id).toBe('mac')
    expect(decision.parts[0]).toContain('regra do bot')
  })

  test('a direct choice outside the rule is refused, not rerouted', async () => {
    const { value, asked } = input({
      policy: { runtimeIds: ['mac'] },
      step: { runtimeId: 'cloud' },
    })
    const error = await refusal(decideRoute(value))

    expect(error.details.reason).toBe('runtime_not_allowed')
    expect(error.message).toContain('Nuvem')
    expect(asked).toEqual([])
  })

  test('a direct choice is not allowed to switch machines when there is no rule', async () => {
    const { value } = input({ step: { runtimeId: 'mac' } })

    expect((await refusal(decideRoute(value))).details.reason).toBe('runtime_not_allowed')
  })

  test('a direct choice inside the rule is respected even when not preferred', async () => {
    const { value } = input({
      policy: { runtimeIds: ['mac', 'mac2'] },
      step: { runtimeId: 'mac2' },
    })
    const decision = await decideRoute(value)

    expect(decision.runtime.id).toBe('mac2')
    expect(decision.parts[0]).toContain('pedido explícito')
  })

  test("a machine that is not the person's own is never chosen", async () => {
    const { value } = input({ policy: { runtimeIds: ['teammate-mac'] } })
    const error = await refusal(decideRoute(value))

    expect(error.details.reason).toBe('runtime_unavailable')
    expect(error.message).toContain('não está entre as suas máquinas')
  })

  test('an offline computer fails explicitly and offers no silent switch to another agent', async () => {
    const { value } = input({
      policy: { runtimeIds: ['mac', 'codex', 'cloud'] },
      candidates: new Map(
        [{ ...mac, blocked: 'o computador está desligado.' }, codex, cloud].map((c) => [c.id, c]),
      ),
    })
    const error = await refusal(decideRoute(value))

    expect(error.details.reason).toBe('runtime_unavailable')
    expect(error.message).toContain('desligado')
    expect(error.message).toContain('Codex')
    expect(error.message).toContain('Nuvem')
  })

  test('a used-up account falls back only to an allowed machine of the same agent and exposure', async () => {
    const { value } = input(
      { policy: { runtimeIds: ['mac', 'cloud', 'mac2'] } },
      {
        mac: { spent: { resetsAt: '2026-12-12T00:00:00Z' }, accountKey: 'a' },
        mac2: { accountKey: 'b' },
      },
    )
    const decision = await decideRoute(value)

    expect(decision.runtime.id).toBe('mac2')
    expect(decision.parts[0]).toContain('reserva autorizada pela regra')
  })

  test('a fallback on the same account is no way past a usage limit', async () => {
    const { value } = input(
      { policy: { runtimeIds: ['mac', 'mac2'] } },
      {
        mac: { spent: { resetsAt: '2026-12-12T00:00:00Z' }, accountKey: 'a' },
        mac2: { accountKey: 'a' },
      },
    )
    const error = await refusal(decideRoute(value))

    expect(error.details.reason).toBe('usage_limit')
    expect(error.message).toContain('2026-12-12')
  })

  test('an allowed Bot model is passed explicitly even with an effort override', async () => {
    const { value } = input({ policy: { models: ['haiku', 'sonnet'] }, step: { effort: 'high' } })

    expect(await decideRoute(value)).toMatchObject({ model: 'sonnet', effort: 'high' })
  })

  test('a model outside the rule is refused', async () => {
    const { value } = input({ policy: { models: ['haiku', 'sonnet'] }, step: { model: 'opus' } })
    const error = await refusal(decideRoute(value))

    expect(error.details.reason).toBe('model_not_allowed')
    expect(error.message).toContain('haiku, sonnet')
  })

  test("the rule's model wins over the Bot's own when the step names none", async () => {
    const { value } = input({ policy: { model: 'haiku', effort: 'low' } })
    const decision = await decideRoute(value)

    expect(decision.model).toBe('haiku')
    expect(decision.effort).toBe('low')
  })

  test("the step's explicit model and effort win among allowed ones", async () => {
    const { value } = input({
      policy: { models: ['haiku', 'opus'], model: 'haiku' },
      step: { model: 'opus', effort: 'high' },
    })
    const decision = await decideRoute(value)

    expect(decision).toMatchObject({ model: 'opus', effort: 'high' })
  })

  test("a Bot model outside the allow-list is replaced by the list's first", async () => {
    const { value } = input({ policy: { models: ['haiku'] } })

    expect((await decideRoute(value)).model).toBe('haiku')
  })

  test('a Bot with no machine and no rule cannot run', async () => {
    const { value } = input({ bot: { name: 'Sem casa' } })

    expect((await refusal(decideRoute(value))).details.reason).toBe('runtime_missing')
  })

  test('the receipt is in English for other locales', async () => {
    const { value } = input({ locale: 'en' })

    expect((await decideRoute(value)).parts[0]).toContain("the Bot's own machine")
  })
})

describe('ruleText', () => {
  test('says the rule in one line, with labels and no ids', () => {
    const text = ruleText(
      { runtimeIds: ['mac'], model: 'sonnet', maxRunsPerMonth: 20, maxCostUsdPerMonth: 5 },
      (id) => (id === 'mac' ? 'Mac do Gui' : id),
      'pt',
    )

    expect(text).toBe(
      'Só em Mac do Gui · modelo padrão sonnet · até 20 execuções/mês · até US$ 5.00/mês medidos.',
    )
  })
})
