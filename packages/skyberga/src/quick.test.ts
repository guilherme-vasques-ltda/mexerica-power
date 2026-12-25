// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { isErrorCode as isErrorCodeV14 } from './v1.4.ts'
import {
  QUICK_ERRORS,
  QUICK_LIMITS,
  VERIFY_ERRORS,
  VERIFY_LIMITS,
  VOICE_ERRORS,
  VOICE_LIMITS,
  isErrorCodeV15,
  isQuickErrorCode,
  isStepExpectation,
  isStepVerifyResult,
  isVerificationJournalEntry,
  isVerificationVerdict,
  isVerifyErrorCode,
  isVoiceErrorCode,
  quickErrorForModel,
  verifyErrorForModel,
  voiceErrorForModel,
} from './v1.5.ts'

describe('quick and voice error vocabularies (v1.5)', () => {
  test('v1.5 accepts all 10 quick_* error codes while v1.4 remains closed', () => {
    expect(QUICK_ERRORS.length).toBe(10)
    for (const code of QUICK_ERRORS) {
      expect(isQuickErrorCode(code)).toBe(true)
      expect(isErrorCodeV15(code)).toBe(true)
      expect(isErrorCodeV14(code)).toBe(false)
      const message = quickErrorForModel(code)

      expect(typeof message).toBe('string')
      expect(message.length).toBeGreaterThan(10)
    }
    expect(isQuickErrorCode('quick_bogus')).toBe(false)
    expect(QUICK_LIMITS.ocrMaxLabels).toBe(200)
    expect(QUICK_LIMITS.maxFindQueryChars).toBe(200)
  })

  test('v1.5 accepts all 3 voice_* error codes while v1.4 remains closed', () => {
    expect(VOICE_ERRORS.slice(0, 3)).toEqual([
      'voice_unavailable',
      'voice_local_unavailable',
      'voice_wake_required',
    ])
    for (const code of VOICE_ERRORS) {
      expect(isVoiceErrorCode(code)).toBe(true)
      expect(isErrorCodeV15(code)).toBe(true)
      expect(isErrorCodeV14(code)).toBe(false)
      const message = voiceErrorForModel(code)

      expect(typeof message).toBe('string')
      expect(message.length).toBeGreaterThan(10)
    }
    expect(isVoiceErrorCode('voice_bogus')).toBe(false)
    expect(VOICE_LIMITS.maxBufferMs).toBe(15_000)
    expect(VOICE_LIMITS.defaultPauseMs).toBe(400)
  })

  test('local dictation adds only permission and language errors to the original voice codes', () => {
    expect(VOICE_ERRORS.slice(3)).toEqual(['voice_permission_denied', 'voice_language_missing'])
    expect(voiceErrorForModel('voice_permission_denied')).toContain('microphone')
    expect(voiceErrorForModel('voice_language_missing')).toContain('language')
  })

  test('v1.5 accepts all 4 verify/plan error codes while v1.4 remains closed', () => {
    expect(VERIFY_ERRORS.length).toBe(4)
    for (const code of VERIFY_ERRORS) {
      expect(isVerifyErrorCode(code)).toBe(true)
      expect(isErrorCodeV15(code)).toBe(true)
      expect(isErrorCodeV14(code)).toBe(false)
      const message = verifyErrorForModel(code)

      expect(typeof message).toBe('string')
      expect(message.length).toBeGreaterThan(10)
    }
    expect(isVerifyErrorCode('verify_bogus')).toBe(false)
    expect(VERIFY_LIMITS.defaultTimeoutMs).toBe(3000)
    expect(VERIFY_LIMITS.maxTimeoutMs).toBe(8000)
    expect(VERIFY_LIMITS.jevTimeoutMs).toBe(1500)
    expect(VERIFY_LIMITS.regionThreshold).toBe(0.015)
    expect(VERIFY_LIMITS.maxContradictionRechecks).toBe(1)
  })

  test('v1.5 step expectations, verdicts and privacy-safe journal guards validate strictly', () => {
    expect(isStepExpectation({ kind: 'none' })).toBe(true)
    expect(isStepExpectation({ kind: 'tree_text', text: 'Salvo' })).toBe(true)
    expect(isStepExpectation({ kind: 'tree_text', text: 'Saved', caseSensitive: true })).toBe(true)
    expect(isStepExpectation({ kind: 'region_change' })).toBe(true)
    expect(
      isStepExpectation({
        kind: 'region_change',
        rect: { x: 10, y: 20, width: 100, height: 40 },
        threshold: 0.02,
      }),
    ).toBe(true)

    // Invalid expectations are rejected without silent truncation.
    expect(isStepExpectation({ kind: 'tree_text', text: '' })).toBe(false)
    expect(isStepExpectation({ kind: 'tree_text', text: '   ' })).toBe(false)
    expect(isStepExpectation({ kind: 'tree_text', text: 'a'.repeat(121) })).toBe(false)
    expect(isStepExpectation({ kind: 'tree_text', text: 'Saved\nnow' })).toBe(false)
    expect(isStepExpectation({ kind: 'tree_text', text: 'Saved', extra: true })).toBe(false)
    expect(isStepExpectation({ kind: 'region_change', threshold: 0 })).toBe(false)
    expect(isStepExpectation({ kind: 'region_change', threshold: 1.5 })).toBe(false)
    expect(isStepExpectation({ kind: 'region_change', threshold: Number.NaN })).toBe(false)
    expect(isStepExpectation({ kind: 'none', extra: 1 })).toBe(false)

    expect(isVerificationVerdict('complete')).toBe(true)
    expect(isVerificationVerdict('incomplete')).toBe(true)
    expect(isVerificationVerdict('unknown')).toBe(true)
    expect(isVerificationVerdict('done')).toBe(false)

    expect(isStepVerifyResult('verified')).toBe(true)
    expect(isStepVerifyResult('failed')).toBe(true)
    expect(isStepVerifyResult('unknown')).toBe(true)
    expect(isStepVerifyResult('ok')).toBe(false)

    expect(
      isVerificationJournalEntry({
        expectation: 'tree_text',
        result: 'verified',
        waitedMs: 120,
        verdict: 'complete',
      }),
    ).toBe(true)
    // Journal entries reject typed/screen text or any unknown property.
    expect(
      isVerificationJournalEntry({
        expectation: 'tree_text',
        result: 'verified',
        waitedMs: 120,
        text: 'secret typed text',
      }),
    ).toBe(false)
    expect(
      isVerificationJournalEntry({
        expectation: 'tree_text',
        result: 'verified',
        waitedMs: -5,
      }),
    ).toBe(false)
  })
})
