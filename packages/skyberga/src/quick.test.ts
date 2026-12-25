// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { isErrorCode as isErrorCodeV14 } from './v1.4.ts'
import {
  QUICK_ERRORS,
  QUICK_LIMITS,
  VERIFY_ERRORS,
  VOICE_ERRORS,
  isQuickErrorCode,
  isStepExpectation,
  isStepVerifyResult,
  isVerificationJournalEntry,
  isVerificationVerdict,
  isVerifyErrorCode,
  isVoiceErrorCode,
} from './v1.5.ts'

describe('quick and voice error vocabularies (v1.5)', () => {
  test('v1.5 accepts every quick_* error code while v1.4 remains closed', () => {
    for (const code of QUICK_ERRORS) {
      expect(isQuickErrorCode(code)).toBe(true)
      expect(isErrorCodeV14(code)).toBe(false)
    }
    expect(isQuickErrorCode('quick_bogus')).toBe(false)
    expect(QUICK_LIMITS.ocrMaxLabels).toBe(200)
  })

  test('v1.5 accepts every voice_* error code while v1.4 remains closed', () => {
    for (const code of VOICE_ERRORS) {
      expect(isVoiceErrorCode(code)).toBe(true)
      expect(isErrorCodeV14(code)).toBe(false)
    }
    expect(isVoiceErrorCode('voice_bogus')).toBe(false)
  })

  test('local dictation adds only permission and language errors to the original voice codes', () => {
    expect(VOICE_ERRORS.slice(3)).toEqual(['voice_permission_denied', 'voice_language_missing'])
  })

  test('v1.5 accepts every verify/plan error code while v1.4 remains closed', () => {
    for (const code of VERIFY_ERRORS) {
      expect(isVerifyErrorCode(code)).toBe(true)
      expect(isErrorCodeV14(code)).toBe(false)
    }
    expect(isVerifyErrorCode('verify_bogus')).toBe(false)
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
