import { describe, expect, test } from 'bun:test'

import {
  DEFAULT_MIN_CONTEXT_TOKENS,
  DEFAULT_PROMPT_CACHE_TTL_MS,
  evaluateIdleWarmCompaction,
  EXTENDED_PROMPT_CACHE_TTL_MS,
  resolvePromptCacheTtlMs,
} from './policy'

const T0 = new Date('2026-12-19T02:00:00.000Z')
const after = (ms: number) => new Date(T0.getTime() + ms)

const baseInput = () => ({
  enabled: true,
  provider: 'claude-code',
  isRecurringSameSession: true,
  nextScheduledRunAt: after(60 * 60_000),
  contextTokens: DEFAULT_MIN_CONTEXT_TOKENS,
  lastTurnCompletedAt: T0,
  now: after(60_000),
})

describe('resolvePromptCacheTtlMs', () => {
  test('defaults to 5 minutes when no extended signal is present', () => {
    expect(resolvePromptCacheTtlMs({})).toBe(DEFAULT_PROMPT_CACHE_TTL_MS)
  })

  test('uses explicit positive promptCacheTtlMs override', () => {
    expect(resolvePromptCacheTtlMs({ promptCacheTtlMs: 120_000 })).toBe(120_000)
  })

  test('detects 1h TTL from extendedPromptCache flag or ephemeral_1h_input_tokens', () => {
    expect(resolvePromptCacheTtlMs({ extendedPromptCache: true })).toBe(
      EXTENDED_PROMPT_CACHE_TTL_MS,
    )
    expect(resolvePromptCacheTtlMs({ rawUsage: { ephemeral_1h_input_tokens: 500 } })).toBe(
      EXTENDED_PROMPT_CACHE_TTL_MS,
    )
    expect(
      resolvePromptCacheTtlMs({
        rawUsage: { cache_creation: { ephemeral_1h_input_tokens: 1200 } },
      }),
    ).toBe(EXTENDED_PROMPT_CACHE_TTL_MS)
    expect(
      resolvePromptCacheTtlMs({
        rawUsage: { raw: { cache_creation: { ephemeral_1h_input_tokens: 100 } } },
      }),
    ).toBe(EXTENDED_PROMPT_CACHE_TTL_MS)
  })
})

describe('evaluateIdleWarmCompaction', () => {
  test('schedules compaction when next scheduled run is after 5m cache expiry', () => {
    const decision = evaluateIdleWarmCompaction(baseInput())

    expect(decision.action).toBe('schedule')
    if (decision.action !== 'schedule') return
    expect(decision.ttlMs).toBe(DEFAULT_PROMPT_CACHE_TTL_MS)
    expect(decision.expiresAt.getTime()).toBe(T0.getTime() + DEFAULT_PROMPT_CACHE_TTL_MS)
    expect(decision.compactAt.getTime()).toBe(after(60_000).getTime())
    expect(decision.reason).toBe('next_run_after_cache_expiry')
  })

  test('skips when next scheduled run is within 5m cache TTL', () => {
    const decision = evaluateIdleWarmCompaction({
      ...baseInput(),
      nextScheduledRunAt: after(4 * 60_000),
    })

    expect(decision).toEqual({ action: 'skip', reason: 'next_run_within_cache_ttl' })
  })

  test('skips when next run is within 1h extended cache TTL', () => {
    const decision = evaluateIdleWarmCompaction({
      ...baseInput(),
      extendedPromptCache: true,
      nextScheduledRunAt: after(30 * 60_000),
    })

    expect(decision).toEqual({ action: 'skip', reason: 'next_run_within_cache_ttl' })
  })

  test('schedules when next run is after 1h extended cache TTL', () => {
    const decision = evaluateIdleWarmCompaction({
      ...baseInput(),
      rawUsage: { cache_creation: { ephemeral_1h_input_tokens: 5_000 } },
      nextScheduledRunAt: after(90 * 60_000),
    })

    expect(decision.action).toBe('schedule')
    if (decision.action !== 'schedule') return
    expect(decision.ttlMs).toBe(EXTENDED_PROMPT_CACHE_TTL_MS)
    expect(decision.expiresAt.getTime()).toBe(T0.getTime() + EXTENDED_PROMPT_CACHE_TTL_MS)
  })

  test('skips when disabled', () => {
    expect(evaluateIdleWarmCompaction({ ...baseInput(), enabled: false })).toEqual({
      action: 'skip',
      reason: 'disabled',
    })
  })

  test('skips non-Claude providers', () => {
    expect(evaluateIdleWarmCompaction({ ...baseInput(), provider: 'codex' })).toEqual({
      action: 'skip',
      reason: 'unsupported_provider',
    })
  })

  test('skips archived or deleted conversations', () => {
    expect(evaluateIdleWarmCompaction({ ...baseInput(), archived: true })).toEqual({
      action: 'skip',
      reason: 'conversation_archived',
    })
    expect(evaluateIdleWarmCompaction({ ...baseInput(), deleted: true })).toEqual({
      action: 'skip',
      reason: 'conversation_archived',
    })
  })

  test('skips when already compacted or last turn was /compact', () => {
    expect(evaluateIdleWarmCompaction({ ...baseInput(), alreadyCompactedForTurn: true })).toEqual({
      action: 'skip',
      reason: 'already_compacted',
    })
    expect(evaluateIdleWarmCompaction({ ...baseInput(), lastTurnText: '  /Compact ' })).toEqual({
      action: 'skip',
      reason: 'last_turn_was_compact',
    })
  })

  test('skips non-recurring or missing next run', () => {
    expect(evaluateIdleWarmCompaction({ ...baseInput(), isRecurringSameSession: false })).toEqual({
      action: 'skip',
      reason: 'not_recurring_same_session',
    })
    expect(evaluateIdleWarmCompaction({ ...baseInput(), nextScheduledRunAt: null })).toEqual({
      action: 'skip',
      reason: 'not_recurring_same_session',
    })
  })

  test('skips when context is below minimum token threshold', () => {
    expect(
      evaluateIdleWarmCompaction({ ...baseInput(), contextTokens: DEFAULT_MIN_CONTEXT_TOKENS - 1 }),
    ).toEqual({ action: 'skip', reason: 'below_min_context_tokens' })
  })

  test('skips when past the warm cache hard deadline', () => {
    // 5m TTL with 45s default safety margin => hard deadline at +255s
    expect(evaluateIdleWarmCompaction({ ...baseInput(), now: after(255_000) })).toEqual({
      action: 'skip',
      reason: 'cache_window_expired',
    })
  })
})
