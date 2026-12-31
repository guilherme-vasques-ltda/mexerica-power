import { randomUUID } from 'node:crypto'

import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { agentTokenUsage } from '@/lib/agent/token-usage'
import { writeRuntimeTurnUsage } from '@/lib/agent/turn-usage-record'
import { queryTeamUsage } from '@/lib/agent/usage-query'

import {
  checkBergaCeiling,
  pickBergaRoute,
  readBergaRoutePolicy,
  releaseBergaRoute,
  updateBergaRoutePolicy,
} from './routing'
import { routingSources } from './routing-candidates'
import { routePolicies, routeReceipts } from './routing-policy'
import { machine, now, refusalOf, routingTeam, step, useMachines } from './routing-test-support'

describe.skipIf(!process.env.TEST_MONGODB_URI)('BERGA routing in MongoDB', () => {
  const { teamId, userId, mateId, scope, bot } = routingTeam()
  const usage = (sessionId: string, cost?: number) => ({
    recordId: randomUUID(),
    sessionId,
    userId,
    teamId,
    operation: 'agent.turn',
    source: 'agent-runtime' as const,
    kind: 'step_total' as const,
    accounting: 'upstream_reported' as const,
    provider: 'anthropic',
    modelId: 'm',
    tokens: {},
    createdAt: now,
    ...(cost === undefined ? {} : { providerCostUsd: cost }),
  })

  test("routes to the owner's rule machine with a readable, persisted receipt", async () => {
    useMachines([machine('cloud', 'Nuvem do time'), machine('mac', 'Mac do Gui', 'local')])
    const b = await bot()
    const view = await updateBergaRoutePolicy(scope, b.sessionId, {
      revision: 0,
      policy: { runtimeIds: ['mac'], model: 'sonnet', maxRunsPerMonth: 5 },
    })

    expect(view.rule).toBe('Só em Mac do Gui · modelo padrão sonnet · até 5 execuções/mês.')
    const route = await pickBergaRoute(scope, b, step, { key: 'r1:0', now })

    expect(route).toMatchObject({ runtimeId: 'mac', model: 'sonnet', policyRevision: 1 })
    expect(route.reason).toContain('Contratos roda em Mac do Gui (regra do bot)')
    expect(route.reason).toContain('execução 1 de 5 no mês')
    const receipt = await routeReceipts().findOne({ botId: b.sessionId, key: 'r1:0' })

    expect(receipt).toMatchObject({ runtimeId: 'mac', model: 'sonnet', month: '2026-12' })
    expect(JSON.stringify(receipt)).not.toContain('contrato anexo')
    expect((await readBergaRoutePolicy(scope, b.sessionId, { now })).receipts[0]?.reason).toBe(
      route.reason,
    )
  })

  test('the run ceiling holds under concurrent picks, and a retried key does not count twice', async () => {
    useMachines([machine('cloud', 'Nuvem do time')])
    const b = await bot()

    await updateBergaRoutePolicy(scope, b.sessionId, {
      revision: 0,
      policy: { maxRunsPerMonth: 2 },
    })
    const results = await Promise.allSettled(
      ['a', 'b', 'c', 'd', 'e'].map((key) => pickBergaRoute(scope, b, step, { key, now })),
    )
    const won = results.filter((r) => r.status === 'fulfilled')

    expect(won).toHaveLength(2)
    expect(await routeReceipts().countDocuments({ botId: b.sessionId })).toBe(2)
    const kept = (await routeReceipts().findOne({ botId: b.sessionId }))?.key ?? ''

    await pickBergaRoute(scope, b, step, { key: kept, now })
    expect(await routeReceipts().countDocuments({ botId: b.sessionId })).toBe(2)
    const refused = await refusalOf(pickBergaRoute(scope, b, step, { key: 'late', now }))

    expect(refused.details.reason).toBe('run_ceiling')
    await releaseBergaRoute(scope, b.sessionId, kept)
    await pickBergaRoute(scope, b, step, { key: 'late', now })
  })

  test('a used-up machine fails explicitly and the reservation is given back', async () => {
    useMachines([machine('cloud', 'Nuvem do time')], ['cloud'])
    const b = await bot()
    const error = await refusalOf(pickBergaRoute(scope, b, step, { key: 'x', now }))

    expect(error.details.reason).toBe('usage_limit')
    expect(error.message).toContain('2026-12-11T17:00')
    expect(await routeReceipts().countDocuments({ botId: b.sessionId })).toBe(0)
  })

  test('a spend ceiling counts only measured cost and refuses what it cannot measure', async () => {
    useMachines([machine('cloud', 'Nuvem do time')])
    const b = await bot()
    const task = await bot({ avatar: undefined, parentSessionId: b.sessionId })

    await updateBergaRoutePolicy(scope, b.sessionId, {
      revision: 0,
      policy: { maxCostUsdPerMonth: 1 },
    })
    await agentTokenUsage().insertOne({
      ...usage(b.sessionId, 0),
      provider: 'openai',
      modelCall: { id: randomUUID(), route: 'openai-responses', dispatchedAt: now },
    })
    await agentTokenUsage().insertOne(usage(task.sessionId, 0.4))
    expect((await pickBergaRoute(scope, b, step, { now })).reason).toContain(
      'gasto medido US$ 0.40 de US$ 1.00',
    )
    await agentTokenUsage().insertOne(usage(b.sessionId, 0.6))
    expect((await refusalOf(pickBergaRoute(scope, b, step, { now }))).details.reason).toBe(
      'spend_ceiling',
    )
    await agentTokenUsage().insertOne(usage(b.sessionId, 0.1))
    expect((await refusalOf(pickBergaRoute(scope, b, step, { now }))).details.reason).toBe(
      'spend_ceiling',
    )
    await agentTokenUsage().deleteMany({ teamId })
    await agentTokenUsage().insertOne(usage(task.sessionId))
    const unmeasured = await refusalOf(pickBergaRoute(scope, b, step, { now }))

    expect(unmeasured.details.reason).toBe('spend_unmeasured')
    expect((await readBergaRoutePolicy(scope, b.sessionId, { now })).usage).toEqual({
      month: '2026-12',
      runs: 1,
      unmeasuredTurns: 1,
    })
    await agentTokenUsage().deleteMany({ teamId })
  })

  test('a finished Task that recorded no usage blocks the spend ceiling, once its turn had time to end', async () => {
    useMachines([machine('cloud', 'Nuvem do time')])
    const b = await bot()
    const at = new Date(now.getTime() - 30_000)
    const task = await bot({
      avatar: undefined,
      parentSessionId: b.sessionId,
      taskReport: { id: 'r', status: 'done', summary: 'ok', at },
    })

    await updateBergaRoutePolicy(scope, b.sessionId, {
      revision: 0,
      policy: { maxCostUsdPerMonth: 1 },
    })
    await pickBergaRoute(scope, b, step, { key: 'next-step', now })
    const later = new Date(now.getTime() + 10 * 60_000)

    // Work from before runs were recorded says nothing, and holds nothing.
    await pickBergaRoute(scope, b, step, { key: 'next-step', now: later })
    await pickBergaRoute(
      scope,
      b,
      { ...step, sessionId: task.sessionId },
      { key: 'next-step', now },
    )

    expect(
      (await refusalOf(pickBergaRoute(scope, b, step, { key: 'later', now: later }))).details
        .reason,
    ).toBe('spend_unmeasured')
    expect(await routeReceipts().countDocuments({ botId: b.sessionId })).toBe(1)
    await agentTokenUsage().insertOne(usage(task.sessionId, 0.2))
    await pickBergaRoute(scope, b, step, { key: 'later', now: later })
    await agentTokenUsage().deleteMany({ teamId })
  })

  test('a plan counts as zero, a key with its cost counts, and a key without it blocks', async () => {
    useMachines([machine('cloud', 'Nuvem do time')])
    const b = await bot()
    const at = new Date(now.getTime() - 10 * 60_000)
    const ran = async (key: string, plan: boolean | undefined) => {
      const task = await bot({ avatar: undefined, parentSessionId: b.sessionId })

      routingSources.accountPlan = () => Promise.resolve(plan)
      await pickBergaRoute(scope, b, { ...step, sessionId: task.sessionId }, { key, now })
      await agentConversations().updateOne(
        { sessionId: task.sessionId },
        { $set: { taskReport: { id: key, status: 'done', summary: 'ok', at } } },
      )

      return task.sessionId
    }
    const next = (key: string) => pickBergaRoute(scope, b, step, { key, now })
    const reasonNow = async () => (await refusalOf(next('next'))).details.reason
    const rows = () => agentTokenUsage()

    // Subscription: a row that says so, one recorded with the computer away, and no row at all.
    await rows().insertOne({ ...usage(await ran('plan-1', true)), accountPlan: true })
    await rows().insertOne(usage(await ran('plan-2', true)))
    await ran('plan-3', true)
    await updateBergaRoutePolicy(scope, b.sessionId, {
      revision: 0,
      policy: { maxCostUsdPerMonth: 1 },
    })
    expect((await next('ok')).reason).toContain('gasto medido US$ 0.00 de US$ 1.00')

    // A key that charges and says how much.
    const key = await ran('key-1', false)

    await rows().insertOne({ ...usage(key, 0.3), accountPlan: false })
    expect((await next('ok')).reason).toContain('gasto medido US$ 0.30 de US$ 1.00')

    // The same key without its cost, then a Task that moved from the plan to a key.
    const extra = { ...usage(key), accountPlan: false }

    await rows().insertOne(extra)
    expect(await reasonNow()).toBe('spend_unmeasured')
    await rows().deleteOne({ recordId: extra.recordId })
    await next('ok')
    await rows().insertOne({ ...usage(await ran('moved', true)), accountPlan: false })
    expect(await reasonNow()).toBe('spend_unmeasured')
    await rows().deleteMany({ teamId })
  })

  test('the person can start over a ceiling, and that run still counts', async () => {
    useMachines([machine('cloud', 'Nuvem do time')])
    const b = await bot()

    await updateBergaRoutePolicy(scope, b.sessionId, {
      revision: 0,
      policy: { maxRunsPerMonth: 1, maxCostUsdPerMonth: 0.01 },
    })
    await pickBergaRoute(scope, b, step, { key: 'a', now })
    expect(
      (await refusalOf(pickBergaRoute(scope, b, step, { key: 'b', now }))).details.reason,
    ).toBe('run_ceiling')
    const over = await pickBergaRoute(scope, b, step, { key: 'b', now, overCeiling: true })

    expect(over.reason).toContain('começou acima do teto porque você pediu')
    expect(await routeReceipts().countDocuments({ botId: b.sessionId })).toBe(2)
  })

  test('asking the same run again keeps its place and rechecks the spend ceiling of now', async () => {
    useMachines([machine('cloud', 'Nuvem do time')])
    const b = await bot()
    const task = await bot({ avatar: undefined, parentSessionId: b.sessionId })
    const again = () => checkBergaCeiling(scope, b, task.sessionId, { now })

    await pickBergaRoute(scope, b, { ...step, sessionId: task.sessionId }, { key: 'r:0', now })
    await again()
    await updateBergaRoutePolicy(scope, b.sessionId, {
      revision: 0,
      policy: { maxRunsPerMonth: 1, maxCostUsdPerMonth: 1 },
    })
    expect((await refusalOf(again())).details.reason).toBe('spend_unmeasured')
    await agentTokenUsage().insertOne(usage(task.sessionId, 0.4))
    await again()
    expect(await routeReceipts().countDocuments({ botId: b.sessionId })).toBe(1)
    await agentTokenUsage().insertOne(usage(task.sessionId, 0.7))
    expect((await refusalOf(again())).details.reason).toBe('spend_ceiling')
    await agentTokenUsage().deleteMany({ teamId })
  })

  test('the choice tells the shared limit by name, and an absent reading stays absent', async () => {
    const list = [machine('cloud', 'Nuvem do time'), machine('mac', 'Mac do Gui', 'local')]

    useMachines(list, [], {
      cloud: {
        accountKey: 'conta-1',
        windows: [{ id: '5h', label: '5-hour', usedPercent: 30, resetsAt: null }],
      },
    })
    const machines = await routingSources.ownMachines(scope, 'pt')

    machines.instances.get('mac')!.local = {
      accountKey: 'conta-1',
      deviceLabel: 'Mac do Gui',
    } as never
    routingSources.ownMachines = () => Promise.resolve(machines)
    const b = await bot()
    const route = await pickBergaRoute(scope, b, step, { now })

    expect(route.choice).toMatchObject({
      why: 'own',
      usedPercent: 30,
      sharedWith: [{ agent: 'Claude Code', computer: 'Mac do Gui' }],
    })
    expect(JSON.stringify(route)).not.toContain('conta-1')
    routingSources.fetchRuntimeQuota = () => Promise.reject(new Error('offline'))
    expect((await pickBergaRoute(scope, b, step, { now })).choice.usedPercent).toBeUndefined()
  })

  test('Anthropic no-cache receipts roll up their full tokens and standard cost once', async () => {
    const { sessionId } = await bot()
    const call = {
      id: randomUUID(),
      route: 'anthropic-messages',
      modelId: 'claude-haiku-5-5',
      dispatchedAt: Date.UTC(2026, 11, 20),
      outcome: 'completed',
      inputTokens: 25,
      newInputTokens: 25,
      outputTokens: 15,
      totalTokens: 40,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      pricingContext: 'anthropic-standard-local-tools',
    }
    const from = new Date()
    const turn = {
      sessionId,
      teamId,
      userId,
      provider: 'anthropic',
      usage: { modelCalls: [call], inputTokens: 5_000, outputTokens: 1_000 },
    }

    await writeRuntimeTurnUsage(turn)
    await writeRuntimeTurnUsage(turn)
    const rows = await queryTeamUsage(teamId, {
      viewerId: userId,
      from,
      to: new Date(Date.now() + 1),
      groupBy: ['model'],
      filters: { task: [sessionId] },
    })

    expect(rows).toEqual([
      expect.objectContaining({
        keys: { model: call.modelId },
        inputTokens: 25,
        cachedInputTokens: 0,
        cacheWriteTokens: 0,
        outputTokens: 15,
        totalTokens: 40,
      }),
    ])
    expect(rows[0]?.costUsd).toBeCloseTo(0.00001, 12)
  })

  test.each([
    {
      modelId: 'gemini-3.6-flash',
      provider: 'google',
      route: 'google-generate-content' as const,
      amount: 0.1,
      cost: { source: 'tariff-estimate' as const, revision: 'google-standard-2026-12-20' },
    },
    {
      modelId: 'grok-4.7',
      provider: 'xai',
      route: 'xai-responses' as const,
      amount: 0,
      cost: { source: 'provider-reported' as const, costInUsdTicks: 0 },
    },
    {
      modelId: 'claude-haiku-5-5',
      provider: 'anthropic',
      route: 'anthropic-messages' as const,
      amount: 0.03762505,
      cost: { source: 'tariff-estimate' as const, revision: 'anthropic-standard-2026-12-20' },
    },
    {
      modelId: 'muse-ember-1.0',
      provider: 'meta',
      route: 'meta-responses' as const,
      amount: 0.049980012,
      cost: { source: 'tariff-estimate' as const, revision: 'meta-standard-2026-12-20' },
    },
  ])(
    'a spend ceiling refuses informational $route costs in both storage formats',
    async (native) => {
      useMachines([machine('cloud', 'Nuvem do time')])
      const b = await bot()
      const task = await bot({ avatar: undefined, parentSessionId: b.sessionId })
      const call = {
        id: randomUUID(),
        route: native.route,
        dispatchedAt: now,
        cost: native.cost,
      }

      await updateBergaRoutePolicy(scope, b.sessionId, {
        revision: 0,
        policy: { maxCostUsdPerMonth: 1 },
      })
      await agentTokenUsage().insertOne(usage(b.sessionId, 0.4))

      const legacy = usage(task.sessionId, native.amount)

      await agentTokenUsage().insertOne({
        ...legacy,
        modelId: native.modelId,
        provider: native.provider,
        modelCall: call,
      })
      const checkCost = async () => {
        const rows = await queryTeamUsage(teamId, {
          viewerId: userId,
          from: now,
          to: new Date(now.getTime() + 1),
          groupBy: ['model'],
          filters: { task: [task.sessionId] },
        })

        expect(rows).toEqual([expect.objectContaining({ costUsd: native.amount })])
        expect((await readBergaRoutePolicy(scope, b.sessionId, { now })).usage).toMatchObject({
          measuredCostUsd: 0.4,
          unmeasuredTurns: 1,
        })
        const refused = await refusalOf(pickBergaRoute(scope, b, step, { now }))

        expect(refused.details.reason).toBe('spend_unmeasured')
      }

      await checkCost()
      await agentTokenUsage().updateOne(
        { recordId: legacy.recordId },
        {
          $set: { modelCall: { ...call, cost: { ...call.cost, usd: native.amount } } },
          $unset: { providerCostUsd: '' },
        },
      )
      await checkCost()
      expect(await routeReceipts().countDocuments({ botId: b.sessionId })).toBe(0)
    },
  )

  test("someone else's Bot, BERGA itself, an archived Bot and a plain chat are refused", async () => {
    useMachines([machine('cloud', 'Nuvem do time')])
    const mates = await bot({ userId: mateId, public: true })
    const berga = await bot({ avatar: undefined, metadata: { source: 'agent.berga' } })
    const archived = await bot({ archivedAt: now })
    const chat = await bot({ avatar: undefined })
    const forged = { ...(await bot()), userId: mateId }

    expect((await refusalOf(pickBergaRoute(scope, mates, step))).details.reason).toBe('not_own_bot')
    expect((await refusalOf(pickBergaRoute(scope, berga, step))).details.reason).toBe('not_a_bot')
    expect((await refusalOf(pickBergaRoute(scope, archived, step))).details.reason).toBe(
      'bot_archived',
    )
    expect((await refusalOf(pickBergaRoute(scope, chat, step))).details.reason).toBe('not_a_bot')
    expect(await pickBergaRoute(scope, forged, step)).toMatchObject({ runtimeId: 'cloud' })
    expect(
      (
        await refusalOf(
          pickBergaRoute({ teamId: new ObjectId().toHexString(), userId }, forged, step),
        )
      ).details.reason,
    ).toBe('not_own_bot')
  })

  test('only the owner edits a rule, only with their own machines, over the latest revision', async () => {
    useMachines([machine('cloud', 'Nuvem do time')])
    const b = await bot()
    const mate = { teamId, userId: mateId }

    expect((await refusalOf(readBergaRoutePolicy(mate, b.sessionId))).code).toBe('bot_not_found')
    expect(
      (
        await refusalOf(
          updateBergaRoutePolicy(scope, b.sessionId, {
            revision: 0,
            policy: { runtimeIds: ['teammate-mac'] },
          }),
        )
      ).code,
    ).toBe('berga_route_invalid')
    expect(
      (
        await refusalOf(
          updateBergaRoutePolicy(scope, b.sessionId, {
            revision: 0,
            policy: { models: ['a'], model: 'b' },
          }),
        )
      ).code,
    ).toBe('berga_route_invalid')
    await updateBergaRoutePolicy(scope, b.sessionId, {
      revision: 0,
      policy: { summary: 'Revisa contratos' },
    })
    expect(
      (
        await refusalOf(
          updateBergaRoutePolicy(scope, b.sessionId, { revision: 0, policy: { summary: 'x' } }),
        )
      ).code,
    ).toBe('berga_route_conflict')
    const cleared = await updateBergaRoutePolicy(scope, b.sessionId, { revision: 1, policy: null })

    expect(cleared).toMatchObject({ revision: 0, policy: null })
    expect(await routePolicies().countDocuments({ botId: b.sessionId })).toBe(0)
  })
})
