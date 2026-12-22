import { AppError } from '@/lib/errors'

import type { VoiceProvider } from './capabilities'

const TONES = ['natural', 'calm', 'animated', 'formal'] as const
const PACES = ['slow', 'normal', 'fast'] as const

type Tone = (typeof TONES)[number]
export type Pace = (typeof PACES)[number]

export type Delivery = { tone?: Tone; pace?: Pace }
export type ReadTuning = Delivery & {
  speed?: number
  stability?: number
  similarity?: number
  styleExaggeration?: number
}

type Control = { min: number; max: number; step: number } | { values: readonly string[] }
type ModelControls = {
  provider: Exclude<VoiceProvider, 'meta'>
  model?: string | null
  controls: Partial<Record<keyof ReadTuning, Control>>
}

const delivery = { tone: { values: TONES }, pace: { values: PACES } }
const ratio = { min: 0, max: 1, step: 0.01 }
const eleven = { stability: ratio, similarity: ratio }
const READ: ModelControls[] = [
  { provider: 'xai', model: null, controls: { speed: { min: 0.7, max: 1.5, step: 0.05 } } },
  { provider: 'elevenlabs', model: 'eleven_v4', controls: eleven },
  { provider: 'elevenlabs', model: 'eleven_v4_turbo', controls: eleven },
  { provider: 'google', model: 'gemini-3.8-flash-tts', controls: delivery },
  { provider: 'google', model: 'gemini-3.8-flash-lite-tts', controls: delivery },
  {
    provider: 'openai',
    model: 'gpt-4o-mini-tts',
    controls: { ...delivery, speed: { min: 0.25, max: 4, step: 0.05 } },
  },
]
const LIVE: ModelControls[] = [{ provider: 'openai', controls: delivery }]

export function offeredTuning(read: readonly VoiceProvider[], live: readonly VoiceProvider[]) {
  return {
    readAloud: READ.filter((row) => read.includes(row.provider)),
    live: LIVE.filter((row) => live.includes(row.provider)),
  }
}

export function voiceFields(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalidTuning()

  return value as Record<string, unknown>
}

const invalidTuning = () =>
  new AppError(422, 'bot_voice_invalid', 'This adjustment is not available for the voice model')

const allowed = (value: unknown, rule: Control) =>
  'values' in rule
    ? typeof value === 'string' && rule.values.includes(value)
    : typeof value === 'number' && Number.isFinite(value) && value >= rule.min && value <= rule.max

function tuning(
  rows: ModelControls[],
  provider: VoiceProvider,
  model: string | null,
  raw: unknown,
) {
  if (raw === undefined) return undefined
  const { controls = {} } =
    rows.find(
      (row) => row.provider === provider && (row.model === undefined || row.model === model),
    ) ?? {}
  const fields = voiceFields(raw)

  for (const [name, value] of Object.entries(fields)) {
    const rule = Object.hasOwn(controls, name) ? controls[name as keyof ReadTuning] : undefined

    if (!rule || !allowed(value, rule)) throw invalidTuning()
  }

  return Object.keys(fields).length > 0 ? (fields as ReadTuning) : undefined
}

export const readTuning = (provider: VoiceProvider, model: string | null, raw: unknown) =>
  tuning(READ, provider, model, raw)

export function liveTuning(
  provider: VoiceProvider,
  model: string,
  fields: Record<string, unknown>,
) {
  const { tone, pace } = fields

  return tuning(LIVE, provider, model, {
    ...(tone === undefined ? {} : { tone }),
    ...(pace === undefined ? {} : { pace }),
  }) as Delivery | undefined
}

const TONE_TEXT: Record<Tone, string> = {
  natural: 'Speak naturally.',
  calm: 'Use a calm and relaxed tone.',
  animated: 'Use a lively and enthusiastic tone.',
  formal: 'Use a composed and formal tone.',
}
const PACE_TEXT: Record<Pace, string> = {
  slow: 'Speak slowly and deliberately.',
  normal: 'Use a normal speaking pace.',
  fast: 'Speak briskly, while staying clear.',
}

/**
 * A live call needs firmer words than a reading for the change to be heard, and to hold for the
 * replies after it.
 */
const LIVE_PACE_TEXT: Record<Pace, string> = {
  slow: 'From now on speak very slowly and deliberately, at about half your usual speaking speed. Lengthen the spoken syllables while keeping the voice natural. Use only brief sentence pauses; do not get slower by inserting long silences.',
  normal:
    'From now on speak at your usual, natural speaking speed, neither slowed down nor hurried.',
  fast: 'From now on speak very fast, at about one and a half times your usual speaking speed, with almost no pauses, while staying clear.',
}

export const livePaceText = (pace: Pace) =>
  `${LIVE_PACE_TEXT[pace]} Keep this pace in every reply until told otherwise.`

export const paceOf = (value: unknown): Pace | undefined => PACES.find((pace) => pace === value)

/** The pace a live call starts with, or nothing when its provider does not take one. */
export const livePace = (provider: VoiceProvider, choice?: Delivery): Pace | undefined =>
  LIVE.some((row) => row.provider === provider && row.controls.pace)
    ? (choice?.pace ?? 'normal')
    : undefined

export function deliveryText(choice?: Delivery): string {
  return [choice?.tone ? TONE_TEXT[choice.tone] : '', choice?.pace ? PACE_TEXT[choice.pace] : '']
    .filter(Boolean)
    .join(' ')
}

/** A live session's instructions with the tone and pace it starts with. */
export function withDelivery(instructions: string, choice?: Delivery): string {
  const delivery = [
    deliveryText({ tone: choice?.tone }),
    choice?.pace ? livePaceText(choice.pace) : '',
  ]
    .filter(Boolean)
    .join(' ')

  return delivery ? `${instructions}\n${delivery}` : instructions
}
export function googleSpeechInput(text: string, tuning: ReadTuning | undefined) {
  const style = deliveryText(tuning)
  const annotations = style ? [{ type: 'speech_metadata', style }] : undefined

  return [{ type: 'user_input', content: [{ type: 'text', text, annotations }] }]
}

export function elevenVoiceSettings(tuning: ReadTuning | undefined) {
  if (!tuning) return {}

  return {
    voice_settings: { stability: tuning.stability, similarity_boost: tuning.similarity },
  }
}
