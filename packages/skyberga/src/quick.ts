// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Closed error vocabularies and shared limits for Skyberga Quick instant commands and local voice.
// Instant commands and local voice stay strictly local; these codes are shared between main and HUD.
import { literal, type Infer } from './schema.ts'

export const QUICK_LIMITS = Object.freeze({
  maxInputChars: 240,
  maxFindQueryChars: 200,
  maxScrollNotches: 20,
  defaultScrollNotches: 3,
  pageScrollRatio: 0.85,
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

export const QUICK_ERRORS = Object.freeze([
  'quick_unknown',
  'quick_unsupported',
  'quick_not_allowed',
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
] as const)

export const isQuickErrorCode = literal(...QUICK_ERRORS)
export type QuickErrorCode = Infer<typeof isQuickErrorCode>

export const isVoiceErrorCode = literal(...VOICE_ERRORS)
export type VoiceErrorCode = Infer<typeof isVoiceErrorCode>

const MODEL_MESSAGES: Readonly<Record<QuickErrorCode, string>> = Object.freeze({
  quick_unknown: 'Local quick command did not match a known instant action.',
  quick_unsupported: 'This local quick command is not supported on this device.',
  quick_not_allowed: 'This local quick command is not allowed in the current session mode.',
  quick_protected_app: 'Instant commands cannot act on a protected app or the Skyberga panel.',
  quick_ambiguous: 'Multiple matching labels were found; ask the user to clarify.',
  quick_target_missing: 'No matching target was found in the active window.',
  quick_stale_target: 'The target moved or changed after approval; re-observe before trying again.',
  quick_review_cancelled: 'The user cancelled the approval card for this click.',
  quick_paused: 'The Skyberga session is paused.',
  quick_url_invalid: 'Only plain http or https URLs without credentials can be opened.',
})

const VOICE_MODEL_MESSAGES: Readonly<Record<VoiceErrorCode, string>> = Object.freeze({
  voice_unavailable: 'Voice input is unavailable right now.',
  voice_local_unavailable: 'On-device speech recognition is unavailable on this device.',
  voice_wake_required: 'Say the configured wake word before issuing a continuous voice command.',
})

/** Short English summary safe to share with the model; never echoes typed or searched text. */
export function quickErrorForModel(code: QuickErrorCode): string {
  return MODEL_MESSAGES[code]
}

/** Short English summary safe to share with the model; never echoes spoken text. */
export function voiceErrorForModel(code: VoiceErrorCode): string {
  return VOICE_MODEL_MESSAGES[code]
}
