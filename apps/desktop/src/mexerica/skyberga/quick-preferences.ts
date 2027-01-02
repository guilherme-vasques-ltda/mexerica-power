// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The master Skyberga switch overrides the Quick preferences shared by main, preload and renderer.

export type SkybergaQuickSettings = {
  enabled: boolean
  ink: boolean
  instant: boolean
  instantInShow: boolean
  /** A number on each control, to choose by. */
  numbers: boolean
  /** Requests kept under a name, done again when the person says it. */
  saved: boolean
  /** Blocks Live. The voice on this Mac is `voiceLocal`. */
  voiceLocalOnly: boolean
  voiceLocal: boolean
  voiceContinuous: boolean
  /** Turns the sound of the Mac down while the person talks. */
  quietMusic: boolean
  /** Answers out loud what was asked out loud, with a voice of this Mac. */
  spokenReply: boolean
  wakeWord: string
  /** Names and words the person says often, for the voice on this Mac to expect. */
  words: readonly string[]
  verify: boolean
  verifyRetryOnce: boolean
  flow: boolean
}

export type SkybergaQuickPatch = Partial<SkybergaQuickSettings>

export const DEFAULT_WAKE_WORD = 'skyberga'

const DISABLED_QUICK_SETTINGS: Readonly<SkybergaQuickSettings> = Object.freeze({
  enabled: false,
  ink: false,
  instant: false,
  instantInShow: false,
  numbers: false,
  saved: false,
  voiceLocalOnly: false,
  voiceLocal: false,
  voiceContinuous: false,
  quietMusic: false,
  spokenReply: false,
  wakeWord: DEFAULT_WAKE_WORD,
  words: Object.freeze([]),
  verify: false,
  verifyRetryOnce: false,
  flow: false,
})

export const DEFAULT_QUICK_SETTINGS = Object.freeze({
  ...DISABLED_QUICK_SETTINGS,
  enabled: true,
  ink: true,
  instant: true,
  numbers: true,
  saved: true,
  voiceLocal: true,
  quietMusic: true,
  spokenReply: true,
})

export const QUICK_CHILD_BOOLEAN_FIELDS = [
  'ink',
  'instant',
  'instantInShow',
  'numbers',
  'saved',
  'voiceLocalOnly',
  'voiceLocal',
  'voiceContinuous',
  'quietMusic',
  'spokenReply',
  'verify',
  'verifyRetryOnce',
  'flow',
] as const

export const QUICK_BOOLEAN_FIELDS = ['enabled', ...QUICK_CHILD_BOOLEAN_FIELDS] as const

export const QUICK_FIELDS = [...QUICK_BOOLEAN_FIELDS, 'wakeWord', 'words'] as const

const MAX_WORDS = 50
const WORD_PATTERN = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._+'’&/-]{0,39}$/u

/** The list as the person types it, with commas or new lines. What is no word is left out. */
export function wordsOf(text: string): string[] {
  const words = text
    .normalize('NFC')
    .split(/[,;\n،、，]/u)
    .map((word) => word.trim().replace(/\s+/gu, ' '))

  return [...new Set(words.filter((word) => WORD_PATTERN.test(word)))].slice(0, MAX_WORDS)
}

const areWords = (value: unknown) =>
  Array.isArray(value) &&
  value.length <= MAX_WORDS &&
  value.every((word) => typeof word === 'string' && WORD_PATTERN.test(word))

const WAKE_WORD_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} -]{0,30}[\p{L}\p{N}]$/u

export function isWakeWord(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value === value.trim() &&
    value.length >= 2 &&
    value.length <= 32 &&
    WAKE_WORD_PATTERN.test(value)
  )
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false
  const proto: unknown = Object.getPrototypeOf(value)

  return proto === Object.prototype || proto === null
}

/** Reads a complete or partial Quick settings object. Returns null when any field is invalid. */
export function readQuickSettings(value: unknown): SkybergaQuickSettings | null {
  if (!isPlainRecord(value)) return null
  if (Reflect.ownKeys(value).length > 0 && !isQuickPatch(value)) return null

  return { ...DEFAULT_QUICK_SETTINGS, ...value }
}

export function isQuickPatch(value: unknown): value is SkybergaQuickPatch {
  if (!isPlainRecord(value)) return false
  const keys = Reflect.ownKeys(value)

  if (
    keys.length === 0 ||
    !keys.every(
      (key) => typeof key === 'string' && (QUICK_FIELDS as readonly string[]).includes(key),
    )
  )
    return false
  for (const field of QUICK_BOOLEAN_FIELDS) {
    if (Object.hasOwn(value, field) && typeof value[field] !== 'boolean') return false
  }
  if (Object.hasOwn(value, 'wakeWord') && !isWakeWord(value.wakeWord)) return false
  if (Object.hasOwn(value, 'words') && !areWords(value.words)) return false

  return true
}

export function validQuickPatch(patch: Record<string, unknown>): boolean {
  if (!Object.hasOwn(patch, 'quick')) return true

  return isQuickPatch(patch.quick)
}

export function asksAnyQuickEnable(patch: SkybergaQuickPatch): boolean {
  return QUICK_BOOLEAN_FIELDS.some((field) => patch[field] === true)
}

export function asksChildQuickEnable(patch: SkybergaQuickPatch): boolean {
  return QUICK_CHILD_BOOLEAN_FIELDS.some((field) => patch[field] === true)
}

/**
 * Each of these has a switch of its own. Some people still have the one that used to be above them
 * turned off, and with it all of them: turning one on brings back that one, and not the others.
 */
export function quickChange(
  raw: SkybergaQuickSettings | undefined,
  patch: SkybergaQuickPatch,
): SkybergaQuickPatch {
  if ((raw ?? DEFAULT_QUICK_SETTINGS).enabled) return patch

  return {
    ...Object.fromEntries(QUICK_CHILD_BOOLEAN_FIELDS.map((field) => [field, false])),
    enabled: true,
    ...patch,
  }
}

/**
 * Effective Quick capabilities after applying the master Skyberga switch and parent flags.
 * When `enabled` (master) or `quick.enabled` is false, every capability resolves to false.
 */
export function effectiveQuickSettings(state: {
  enabled: boolean
  quick?: SkybergaQuickSettings
}): SkybergaQuickSettings {
  const raw = state.quick ?? DEFAULT_QUICK_SETTINGS

  if (!state.enabled || !raw.enabled) {
    return { ...DISABLED_QUICK_SETTINGS, wakeWord: raw.wakeWord, words: raw.words }
  }

  return {
    enabled: true,
    ink: raw.ink,
    instant: raw.instant,
    instantInShow: raw.instant && raw.instantInShow,
    numbers: raw.instant && raw.numbers,
    saved: raw.saved,
    voiceLocalOnly: raw.voiceLocalOnly,
    voiceLocal: raw.voiceLocal,
    voiceContinuous: raw.voiceLocal && raw.voiceContinuous,
    quietMusic: raw.voiceLocal && raw.quietMusic,
    spokenReply: raw.voiceLocal && raw.spokenReply,
    wakeWord: raw.wakeWord,
    words: raw.words,
    verify: raw.verify,
    verifyRetryOnce: raw.verify && raw.verifyRetryOnce,
    flow: raw.flow,
  }
}
