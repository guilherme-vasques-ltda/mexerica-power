import { describe, expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'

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
import type { AgentConversation } from '@/lib/agent/db/shared'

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

  test("one decision per wake, only on the person's own private task", async () => {
    const shared = own('shared', { userId: 'u2', participantIds: ['u1'], generalAccess: 'view' })
    const { calls, deps } = harness([shared, own('a'), own('b')])
    const out = await runDirectorWake(scope, doc(), { sweep: false }, deps)

    expect(calls).toEqual(['a'])
    expect(out.outcome).toBe('proposed')
    expect(out.summary?.lines.find((l) => l.sessionId === 'a')?.verdict).toBe('needs_you')
    expect(out.seen?.map((e) => e.sessionId).sort()).toEqual(['a', 'shared'])
    await runDirectorWake(scope, doc({ seen: out.seen }), { sweep: false }, deps)
    expect(calls).toEqual(['a', 'b'])
  })

  test('one private job advances even behind five decisions. Pending diagnoses never request help', async () => {
    const questions = Array.from({ length: 5 }, (_, i) =>
      own(String(i), {
        inputRequests: [
          {
            id: 'q',
            status: 'open',
            category: 'approval',
            question: 'Which?',
            askedAt: minutesAgo(5),
          },
        ],
      } as Partial<AgentConversation>),
    )
    const { calls, deps } = harness([...questions, own('sixth')])
    const out = await runDirectorWake(scope, doc(), { sweep: false }, deps)

    expect(calls).toEqual(['sixth'])
    expect(out.lines).toHaveLength(5)
    expect(out.lines.at(-1)?.reason).toBe('proposal')
    const many = await runDirectorWake(
      scope,
      doc(),
      { sweep: false },
      harness(['a', 'b', 'c', 'd', 'e'].map((id) => own(id))).deps,
    )

    expect(many.lines.filter((line) => line.verdict === 'needs_you')).toHaveLength(1)
    expect(many.lines.filter((line) => line.reason === 'queued')).toHaveLength(4)
  })

  test('rechecks distinguish new questions from background activity on the same question', async () => {
    const question = (id: string, minutes: number) =>
      own('s', {
        lastActiveAt: minutesAgo(minutes),
        inputRequests: [
          { id, status: 'open', category: 'approval', question: 'Which?', askedAt: minutesAgo(20) },
        ],
      } as Partial<AgentConversation>)
    const first = await runDirectorWake(
      scope,
      doc(),
      { sweep: false },
      harness([question('a', 10)]).deps,
    )
    const next = doc({ seen: first.seen })

    expect(first.noticed).toBe(true)
    expect(
      (await runDirectorWake(scope, next, { sweep: true }, harness([question('a', 5)]).deps))
        .noticed,
    ).toBe(false)
    expect(
      (await runDirectorWake(scope, next, { sweep: false }, harness([question('b', 10)]).deps))
        .noticed,
    ).toBe(true)
  })

  test('a failed or unconfirmed diagnosis rotates to the next task without claiming success', async () => {
    const { deps, calls } = harness([own('a'), own('b')])
    const failed = await runDirectorWake(
      scope,
      doc(),
      { sweep: false },
      {
        ...deps,
        diagnose: async () => ({ checked: 1, created: 0, failed: 1, proposals: [] }),
      },
    )

    expect(failed.seen).toEqual([])
    expect(failed.noticed).toBe(false)
    await runDirectorWake(scope, doc({ deferred: failed.deferred }), { sweep: false }, deps)
    expect(calls).toEqual(['b'])
    const missing = await runDirectorWake(
      scope,
      doc(),
      { sweep: false },
      {
        ...deps,
        diagnose: async () => ({ checked: 1, created: 1, failed: 0, proposals: [] }),
      },
    )

    expect(missing.lines[0]?.reason).toBe('queued')
    expect(missing.seen).toEqual([])
  })

  test('a runtime error on one conversation leaves the next one eligible', async () => {
    const { deps, calls } = harness([own('a'), own('b')])
    const failed = await runDirectorWake(
      scope,
      doc(),
      { sweep: false },
      {
        ...deps,
        diagnose: () =>
          Promise.reject(new AppError(409, 'berga_runtime_unsupported', 'unavailable')),
      },
    )

    expect(failed.skipReason).toBe('no_model')
    expect(failed.usedModel).toBe(false)
    await runDirectorWake(scope, doc({ deferred: failed.deferred }), { sweep: false }, deps)
    expect(calls).toEqual(['b'])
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
    expect(atCap.seen).toEqual([])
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

  test('one 429 per connection, isolated cooldown, other accounts can still run', async () => {
    const a = { engine: 'mexerica-engine', runtimeId: 'local_a', model: 'example' } as const
    const b = { ...a, runtimeId: 'local_b' }
    const tries: string[] = []
    const chain = classifyWithChain([a, a, b], 'role', (s) => {
      tries.push(s.userId)

      return Promise.reject(new AppError(429, 'limit', 'busy'))
    })
    const candidate = {
      sessionId: 's',
      taskTitle: 'task',
      lastHumanMessageId: 'm',
      idleMinutes: 10,
      interrupted: false,
      excerpt: [],
    }

    for (const userId of ['a', 'a', 'b'])
      await expect(chain({ ...scope, userId }, candidate, 'en')).rejects.toThrow()
    expect(tries).toEqual(['a', 'a', 'b', 'b'])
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
