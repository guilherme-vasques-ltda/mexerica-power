// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Closed error vocabularies and shared limits for Skyberga Quick instant commands and local voice.
// Instant commands and local voice stay strictly local; these codes are shared between main and HUD.
import { isBounds } from './actions.ts'
import { bool, finite, literal, record, refine, type Infer } from './schema.ts'

export const QUICK_LIMITS = Object.freeze({
  maxInputChars: 240,
  maxFindQueryChars: 200,
  maxScrollNotches: 20,
  defaultScrollNotches: 3,
  ocrMaxLabels: 200,
  ocrMaxTextChars: 200,
  ocrTimeoutMs: 400,
} as const)

export const VOICE_LIMITS = Object.freeze({
  sampleRateHz: 16_000,
  frameMs: 20,
  maxBufferMs: 15_000,
  minPauseMs: 350,
  defaultPauseMs: 400,
  maxPauseMs: 500,
  silenceCloseMs: 850,
  wakeDebounceMs: 1200,
  overlapDedupeWords: 6,
  maxTranscriptChars: 2000,
} as const)

export const VERIFY_LIMITS = Object.freeze({
  defaultTimeoutMs: 3000,
  maxTimeoutMs: 8000,
  jevTimeoutMs: 1500,
  regionThreshold: 0.015,
  maxExpectTextChars: 120,
  maxGoalChars: 240,
} as const)

export const QUICK_ERRORS = Object.freeze([
  'quick_unknown',
  'quick_unsupported',
  'quick_screen_unreadable',
  'quick_not_allowed',
  'quick_corner_disabled',
  'quick_protected_app',
  'quick_ambiguous',
  'quick_target_missing',
  'quick_stale_target',
  'quick_review_cancelled',
  'quick_paused',
  'quick_url_invalid',
] as const)

export const VOICE_ERRORS = Object.freeze([
  'voice_unavailable',
  'voice_local_unavailable',
  'voice_wake_required',
  'voice_permission_denied',
  'voice_language_missing',
] as const)

export const VERIFY_ERRORS = Object.freeze([
  'verify_unconfirmed',
  'verify_failed',
  'plan_aborted',
  'plan_step_failed',
] as const)

export const STEP_EXPECTATION_KINDS = Object.freeze(['tree_text', 'region_change', 'none'] as const)

export const VERIFICATION_VERDICTS = Object.freeze(['complete', 'incomplete', 'unknown'] as const)

export const STEP_VERIFY_RESULTS = Object.freeze(['verified', 'failed', 'unknown'] as const)

export const isQuickErrorCode = literal(...QUICK_ERRORS)
export type QuickErrorCode = Infer<typeof isQuickErrorCode>

export const isVoiceErrorCode = literal(...VOICE_ERRORS)
export type VoiceErrorCode = Infer<typeof isVoiceErrorCode>

export const isVerifyErrorCode = literal(...VERIFY_ERRORS)
export type VerifyErrorCode = Infer<typeof isVerifyErrorCode>

export const isStepExpectationKind = literal(...STEP_EXPECTATION_KINDS)
export type StepExpectationKind = Infer<typeof isStepExpectationKind>

export const isVerificationVerdict = literal(...VERIFICATION_VERDICTS)
export type VerificationVerdict = Infer<typeof isVerificationVerdict>

export const isStepVerifyResult = literal(...STEP_VERIFY_RESULTS)
export type StepVerifyResult = Infer<typeof isStepVerifyResult>

const hasControlChar = (value: string) =>
  Array.from(value).some((char) => {
    const code = char.charCodeAt(0)

    return code < 32 || code === 127
  })

const expectText = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length >= 1 &&
  value.length <= VERIFY_LIMITS.maxExpectTextChars &&
  value.trim().length > 0 &&
  !hasControlChar(value)

const thresholdNumber = refine(finite, (value) => value > 0 && value <= 1)
const nonNegativeFinite = refine(finite, (value) => value >= 0)

const isTreeTextExpectation = record(
  { kind: literal('tree_text'), text: expectText },
  { caseSensitive: bool },
)

const isRegionChangeExpectation = record(
  { kind: literal('region_change') },
  { rect: isBounds, threshold: thresholdNumber },
)

const isNoneExpectation = record({ kind: literal('none') })

export type TreeTextExpectation = Infer<typeof isTreeTextExpectation>
export type RegionChangeExpectation = Infer<typeof isRegionChangeExpectation>
export type NoneExpectation = Infer<typeof isNoneExpectation>
export type StepExpectation = TreeTextExpectation | RegionChangeExpectation | NoneExpectation

export function isStepExpectation(value: unknown): value is StepExpectation {
  return (
    isTreeTextExpectation(value) || isRegionChangeExpectation(value) || isNoneExpectation(value)
  )
}

// Privacy-safe local verification journal record: strictly closed keys, zero typed/screen text.
export const isVerificationJournalEntry = record(
  {
    expectation: isStepExpectationKind,
    result: isStepVerifyResult,
    waitedMs: nonNegativeFinite,
  },
  {
    verdict: isVerificationVerdict,
    code: isVerifyErrorCode,
    rechecked: bool,
    retryEligible: bool,
  },
)
export type VerificationJournalEntry = Infer<typeof isVerificationJournalEntry>
