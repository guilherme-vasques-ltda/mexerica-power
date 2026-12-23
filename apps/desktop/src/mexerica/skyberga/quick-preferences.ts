// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The master Skyberga switch overrides the Quick preferences shared by main, preload and renderer.

export type SkybergaQuickSettings = {
  enabled: boolean
  ink: boolean
  instant: boolean
  instantInShow: boolean
  /** Blocks Live. The voice on this Mac is `voiceLocal`. */
  voiceLocalOnly: boolean
  voiceLocal: boolean
  voiceContinuous: boolean
  wakeWord: string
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
  voiceLocalOnly: false,
  voiceLocal: false,
  voiceContinuous: false,
  wakeWord: DEFAULT_WAKE_WORD,
  verify: false,
  verifyRetryOnce: false,
  flow: false,
})

export const DEFAULT_QUICK_SETTINGS = Object.freeze({
  ...DISABLED_QUICK_SETTINGS,
  enabled: true,
  ink: true,
  instant: true,
  voiceLocal: true,
})

export const QUICK_BOOLEAN_FIELDS = [
  'enabled',
  'ink',
  'instant',
  'instantInShow',
  'voiceLocalOnly',
  'voiceLocal',
  'voiceContinuous',
  'verify',
  'verifyRetryOnce',
  'flow',
] as const

export const QUICK_CHILD_BOOLEAN_FIELDS = [
  'ink',
  'instant',
  'instantInShow',
  'voiceLocalOnly',
  'voiceLocal',
  'voiceContinuous',
  'verify',
  'verifyRetryOnce',
  'flow',
] as const

export const QUICK_FIELDS = [...QUICK_BOOLEAN_FIELDS, 'wakeWord'] as const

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
  const keys = Reflect.ownKeys(value)

  if (
    !keys.every(
      (key) => typeof key === 'string' && (QUICK_FIELDS as readonly string[]).includes(key),
    )
  )
    return null

  const out: SkybergaQuickSettings = { ...DEFAULT_QUICK_SETTINGS }

  for (const field of QUICK_BOOLEAN_FIELDS) {
    if (!Object.hasOwn(value, field)) continue
    if (typeof value[field] !== 'boolean') return null
    out[field] = value[field]
  }
  if (Object.hasOwn(value, 'wakeWord')) {
    if (!isWakeWord(value.wakeWord)) return null
    out.wakeWord = value.wakeWord
  }

  return out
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
 * Effective Quick capabilities after applying the master Skyberga switch and parent flags.
 * When `enabled` (master) or `quick.enabled` is false, every capability resolves to false.
 */
export function effectiveQuickSettings(state: {
  enabled: boolean
  quick?: SkybergaQuickSettings
}): SkybergaQuickSettings {
  const raw = state.quick ?? DEFAULT_QUICK_SETTINGS

  if (!state.enabled || !raw.enabled) {
    return { ...DISABLED_QUICK_SETTINGS, wakeWord: raw.wakeWord }
  }

  return {
    enabled: true,
    ink: raw.ink,
    instant: raw.instant,
    instantInShow: raw.instant && raw.instantInShow,
    voiceLocalOnly: raw.voiceLocalOnly,
    voiceLocal: raw.voiceLocal,
    voiceContinuous: raw.voiceLocal && raw.voiceContinuous,
    wakeWord: raw.wakeWord,
    verify: raw.verify,
    verifyRetryOnce: raw.verify && raw.verifyRetryOnce,
    flow: raw.flow,
  }
}
