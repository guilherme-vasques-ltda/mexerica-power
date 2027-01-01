import { describe, expect, test } from 'bun:test'

import { systemSender } from '@/lib/agent/message-system-sender'
import { AppError } from '@/lib/errors'

import { defaultGateDeps } from './autopilot-gate'
import { rememberEvaluation, selectDirectorEvaluation } from './director-evaluation'
import { classifyRow } from './director-gate'
import { DEFAULT_PREFERENCES } from './brief-policy'
import { classifyCandidate } from './autopilot-classifier'
import { GatewayUnusableError } from './autopilot-gateway'
import { classifyWithChain, fallsThrough, modelDeps } from './director-model'
import { DEFAULT_DIRECTOR_SETTINGS } from './director-policy'
import { runDirectorWake } from './director-wake'

import type { AutopilotDiagnoseResult } from './autopilot'
import type { DirectorGateDeps } from './director-gate'
import type { DirectorDoc } from './director-store'
import type { WakeDeps } from './director-wake'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'

const candidateFor: WakeDeps['select'] = (_scope, items, record, now) => {
  const first = items.find(
    ({ sessionId }) => !record.seen?.some((entry) => entry.sessionId === sessionId),
  )

  return Promise.resolve(
    first && {
      sessionId: first.sessionId,
      taskTitle: first.title,
      lastHumanMessageId: 'human-1',
      humanAt: now,
      idleMinutes: first.idleMinutes,
      interrupted: false,
      excerpt: [],
    },
  )
}

const scope = { teamId: 't1', userId: 'u1' }
// 15:00 UTC is 12:00 in São Paulo: outside the default quiet hours.
const now = new Date('2026-12-17T15:00:00Z')
const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000)

const doc = (extra: Partial<DirectorDoc> = {}): DirectorDoc => ({
  ...scope,
  settings: { ...DEFAULT_DIRECTOR_SETTINGS },
  revision: 0,
  enrolledAt: now,
  updatedAt: now,
  ...extra,
})

const own = (sessionId: string, extra: Partial<AgentConversation> = {}) =>
  ({
    sessionId,
    teamId: 't1',
    userId: 'u1',
    title: sessionId,
    lastActiveAt: minutesAgo(30),
    metadata: { source: 'app' },
    generalAccess: 'none',
    ...extra,
  }) as AgentConversation

const gate = (rows: AgentConversation[]): DirectorGateDeps => ({
  findVisible: () => Promise.resolve(rows),
  access: (list) => Promise.resolve(list.map(() => ({}))),
  activeRuns: (list) => Promise.resolve(list.map(() => null)),
})

function harness(rows: AgentConversation[], extra: Partial<WakeDeps> = {}) {
  const calls: string[] = []
  const result: AutopilotDiagnoseResult = {
    checked: 1,
    created: 1,
    failed: 0,
    proposals: [],
  }
  const deps: WakeDeps = {
    now: () => now,
    briefPrefs: () => Promise.resolve(DEFAULT_PREFERENCES),
    gate: gate(rows),
    select: candidateFor,
    diagnose: (_s, item) => {
      calls.push(item.sessionId)

      return Promise.resolve({
        ...result,
        proposals: [
          {
            id: 'p',
            sessionId: item.sessionId,
            taskTitle: item.title,
            verdict: 'nudge',
            reasonCode: 'awaiting_confirmation',
            summary: 'ok',
            confidence: 'high',
            analyzedAt: now.toISOString(),
          },
        ],
      })
    },
    usageShare: () => Promise.resolve(0.1),
    plan: () => Promise.resolve('free'),
    ...extra,
  }

  return { calls, deps }
}

describe('Director wake', () => {
  test('nothing new: zero model calls and no card', async () => {
    const { calls, deps } = harness([own('a')])
    const out = await runDirectorWake(
      scope,
      doc({ seen: [{ sessionId: 'a', at: minutesAgo(30) }] }),
      { sweep: false },
      deps,
    )

    expect(out.outcome).toBe('nothing_new')
    expect(calls).toEqual([])
    expect(out.summary).toBeUndefined()
    expect(out.usedModel).toBe(false)
  })

  test('counts model usage when a stale result adds nothing to the summary', async () => {
    const { deps } = harness([own('a')], {
      select: (scope, items, record, now) =>
        candidateFor(scope, items, { ...record, seen: [] }, now),
      diagnose: (_scope, _item, _record, onPrompt) => {
        onPrompt(24)

        return Promise.resolve({ checked: 0, created: 0, failed: 0, proposals: [] })
      },
    })
    const seen = [{ sessionId: 'a', at: minutesAgo(30) }]
    const out = await runDirectorWake(scope, doc({ seen }), { sweep: false }, deps)

    expect(out.outcome).toBe('nothing_new')
    expect(out.summary).toBeUndefined()
    expect(out.usedModel).toBe(true)
    expect(out.tokens).toBe(24)
    expect(out.evaluations).toBeUndefined()
  })

  test("one decision per wake, only on the person's own private task", async () => {
    const shared = own('shared', { userId: 'u2', participantIds: ['u1'], generalAccess: 'view' })
    const { calls, deps } = harness([shared, own('a'), own('b')])
    const out = await runDirectorWake(scope, doc(), { sweep: false }, deps)

    expect(calls).toEqual(['a'])
    expect(out.outcome).toBe('proposed')
    expect(out.summary?.lines.find((l) => l.sessionId === 'a')?.verdict).toBe('unblocked')
    expect(out.seen?.map((e) => e.sessionId).sort()).toEqual(['a', 'b', 'shared'])
  })

  test('the daily cap and the usage guard keep the model out but still summarize', async () => {
    const capped = harness([own('a')])
    const atCap = await runDirectorWake(
      scope,
      doc({ day: '2026-12-17', modelWakesToday: 12 }),
      { sweep: false },
      capped.deps,
    )

    expect(capped.calls).toEqual([])
    expect(atCap.skipReason).toBe('daily_limit')
    expect(atCap.summary?.lines).toHaveLength(1)
    const busy = harness([own('a')], { usageShare: () => Promise.resolve(0.85) })
    const guarded = await runDirectorWake(scope, doc(), { sweep: false }, busy.deps)

    expect(busy.calls).toEqual([])
    expect(guarded.skipReason).toBe('usage_limit')
    const off = harness([own('a')], { usageShare: () => Promise.resolve(0.99) })

    await runDirectorWake(
      scope,
      doc({ settings: { ...DEFAULT_DIRECTOR_SETTINGS, limitGuard: 'off' } }),
      { sweep: false },
      off.deps,
    )
    expect(off.calls).toEqual(['a'])
  })

  test('quiet hours and focus skip the whole wake without counting it', async () => {
    const { calls, deps } = harness([own('a')], {
      briefPrefs: () => Promise.resolve({ ...DEFAULT_PREFERENCES, focus: true }),
    })
    const out = await runDirectorWake(scope, doc(), { sweep: false }, deps)

    expect(out.skipReason).toBe('focus')
    expect(out.counted).toBe(false)
    expect(calls).toEqual([])
  })

  test('one notice only when it matters and within the daily notice cap', async () => {
    const failed = own('f', {
      taskReport: { status: 'failed', at: minutesAgo(10) },
    } as Partial<AgentConversation>)
    const first = await runDirectorWake(scope, doc(), { sweep: false }, harness([failed]).deps)

    expect(first.noticed).toBe(true)
    expect(first.summary?.notice).toBe(true)
    const full = await runDirectorWake(
      scope,
      doc({ day: '2026-12-17', noticesToday: 3 }),
      { sweep: false },
      harness([failed]).deps,
    )

    expect(full.noticed).toBe(false)
    const calm = await runDirectorWake(scope, doc(), { sweep: false }, harness([own('a')]).deps)

    expect(calm.noticed).toBe(false)
  })
})

describe('Director owner request selection', () => {
  const item = classifyRow(own('a'), scope.userId, now)
  const human = (id: string, extra: Partial<AgentMessage> = {}): AgentMessage => ({
    sessionId: 'a',
    userId: scope.userId,
    messageId: id,
    index: 0,
    role: 'user',
    parts: [{ type: 'text', text: 'Please check the quote' }],
    metadata: {
      version: 1,
      source: 'nuphos',
      sentAt: minutesAgo(60).toISOString(),
      sender: { type: 'user', id: scope.userId, displayName: 'Owner' },
    },
    createdAt: minutesAgo(60),
    updatedAt: minutesAgo(60),
    ...extra,
  })
  const answer = human('reply', { index: 10, role: 'assistant' })

  function pick(inputs: AgentMessage[], record = doc(), at = now) {
    return selectDirectorEvaluation(scope, [item], record, at, {
      ...defaultGateDeps,
      findIdleCandidates: () => Promise.resolve([own('a')]),
      externalLinks: () => Promise.resolve(new Set()),
      activeRuns: () => Promise.resolve(['idle']),
      hasFullAccess: () => Promise.resolve(false),
      queueState: () => Promise.resolve('idle'),
      readRecentMessages: () => Promise.resolve([...inputs, answer]),
      existingIds: () => Promise.resolve(new Set()),
    })
  }

  test('an empty evaluation stays done even when activity changes, and a new direct message qualifies', async () => {
    const first = await pick([human('first')])

    expect(first?.lastHumanMessageId).toBe('first')
    const record = doc({
      evaluations: rememberEvaluation(doc(), first!, now, false),
      seen: [{ sessionId: 'a', at: now }],
    })

    expect(await pick([human('first')], record)).toBeUndefined()
    expect((await pick([human('first'), human('second')], record))?.lastHumanMessageId).toBe(
      'second',
    )
  })

  test('a new automation or a third party never starts an evaluation', async () => {
    const original = human('owner')

    for (const latest of [
      human('forwarded', {
        metadata: {
          ...original.metadata!,
          sender: {
            ...original.metadata!.sender,
            onBehalfOf: { id: scope.userId, displayName: 'Owner' },
          },
        },
      }),
      human('trigger', { metadata: systemSender('trigger:prices', 'Price update') }),
      human('bridge', { origin: { surface: 'slack', workspaceId: 'T1', channelId: 'C1' } }),
      human('other', { userId: 'teammate' }),
      human('plan', { turnKind: 'plan-approval' }),
    ]) {
      expect(await pick([original, latest])).toBeUndefined()
    }
  })

  test('temporary failures retain the request with a wait and a limit on attempts', async () => {
    const message = human('first')
    const candidate = (await pick([message]))!
    let record = doc({ evaluations: rememberEvaluation(doc(), candidate, now, true) })
    const later = new Date(+now + 15 * 60_000)

    expect(await pick([message], record)).toBeUndefined()
    expect((await pick([message], record, later))?.lastHumanMessageId).toBe('first')
    record = doc({ evaluations: rememberEvaluation(record, candidate, later, true) })
    const third = new Date(+later + 15 * 60_000)

    expect((await pick([message], record, third))?.lastHumanMessageId).toBe('first')
    record = doc({ evaluations: rememberEvaluation(record, candidate, third, true) })
    expect(await pick([message], record, new Date(+third + 15 * 60_000))).toBeUndefined()
  })
})

describe('Director model chain', () => {
  test('one model call per decision: role and rules in one pass, a nudge never high', async () => {
    const prompts: string[] = []
    const candidate = {
      sessionId: 'a',
      taskTitle: 'a',
      lastHumanMessageId: 'm',
      idleMinutes: 5,
      interrupted: false,
      excerpt: [],
    }
    const result = await classifyCandidate(scope, candidate, 'pt-BR', {
      singlePass: true,
      guidance: 'Seja breve.',
      rules: [{ kind: 'boundary', title: 'Releases', instruction: 'Deixe releases para o dono.' }],
      completeViaGateway: (_s, _sys, user) => {
        prompts.push(user)

        return Promise.resolve(
          JSON.stringify({
            verdict: 'nudge',
            reasonCode: 'awaiting_confirmation',
            summary: 'ok',
            suggestedReply: 'Pode seguir.',
            confidence: 'high',
          }),
        )
      },
    })

    expect(prompts).toHaveLength(1)
    expect(prompts[0]).toContain('<owner_director_role>')
    expect(prompts[0]).toContain('<owner_operational_rules>')
    expect(result.confidence).toBe('medium')
  })

  test('a paid but unusable gateway answer never opens a runtime or a reserve', async () => {
    let runtime = 0
    const candidate = {
      sessionId: 'a',
      taskTitle: 'a',
      lastHumanMessageId: 'm',
      idleMinutes: 5,
      interrupted: false,
      excerpt: [],
    }

    await expect(
      classifyCandidate(scope, candidate, 'pt-BR', {
        singlePass: true,
        completeViaGateway: () => Promise.reject(new GatewayUnusableError()),
        resolveRuntime: () => {
          runtime += 1

          return Promise.reject(new Error('unexpected'))
        },
      }),
    ).rejects.toThrow('unusable')
    expect(runtime).toBe(0)
    expect(fallsThrough(new GatewayUnusableError())).toBe(false)
  })

  test('falls to the next model only on an engine or quota failure', async () => {
    const tried: string[] = []
    const chain = classifyWithChain(
      [{ engine: 'codex' }, { engine: 'mexerica-ai', model: 'r1' }, { engine: 'berga' }],
      'role',
      (_s, _c, _l, options) => {
        expect(options.singlePass).toBe(true)
        tried.push(options.resolveRuntime ? 'gateway-only' : 'berga')
        if (options.resolveRuntime)
          return Promise.reject(new AppError(409, 'berga_runtime_unsupported', 'x'))

        return Promise.resolve({
          verdict: 'needs_user',
          reasonCode: 'unclear',
          summary: 's',
          confidence: 'low',
        })
      },
    )
    const candidate = {
      sessionId: 'a',
      taskTitle: 'a',
      lastHumanMessageId: 'm',
      idleMinutes: 5,
      interrupted: false,
      excerpt: [],
    }

    await chain(scope, candidate, 'pt-BR')
    expect(tried).toEqual(['gateway-only', 'berga'])
    const strict = classifyWithChain([{ engine: 'berga' }, { engine: 'berga' }], 'role', () =>
      Promise.reject(new Error('invalid JSON')),
    )

    await expect(strict(scope, candidate, 'pt-BR')).rejects.toThrow('invalid JSON')
  })

  test('passes the chosen model and level to the runtime, never for other engines', () => {
    expect(
      modelDeps({ engine: 'claude-code', model: 'm', effort: 'high' })?.runtimeDefaults,
    ).toEqual({
      model: 'm',
      effort: 'high',
    })
    expect(modelDeps({ engine: 'codex' })).toBeNull()
    const berga = modelDeps({ engine: 'berga' })

    expect(Object.keys(berga ?? {})).toEqual(['completeViaGateway'])
  })
})
