export const BOT_VOICE_AREAS = ['readAloud', 'live', 'tools'] as const
export const BOT_READ_PROVIDERS = ['google', 'xai', 'elevenlabs', 'openai'] as const
export const VOICE_TONES = ['natural', 'calm', 'animated', 'formal'] as const
export const VOICE_PACES = ['slow', 'normal', 'fast'] as const
export const BOT_VOICE_SILENCES = [30, 60, 120, 300] as const

export type Area = (typeof BOT_VOICE_AREAS)[number]
export type Tone = (typeof VOICE_TONES)[number]
export type Pace = (typeof VOICE_PACES)[number]
export type ReadTuning = {
  speed?: number
  tone?: Tone
  pace?: Pace
  stability?: number
  similarity?: number
  styleExaggeration?: number
}
export type CloudRead = {
  provider: (typeof BOT_READ_PROVIDERS)[number]
  model: string | null
  voice: string
  tuning?: ReadTuning
}
export type ReadReserve = { primaryProvider: CloudRead['provider']; choice: CloudRead }
export type ReadReserveView = ReadReserve & { noticeVersion: number; active: boolean }
export type ReadReserveChange = (ReadReserve & { acceptedNoticeVersion: 1 }) | null
export type ReadAloud = {
  enabled: boolean
  choice: null | { provider: 'device'; voice?: string } | CloudRead
}
export type Live = {
  enabled: boolean
  choice: null | {
    provider: 'openai' | 'google'
    model: string
    voice: string
    tone?: Tone
    pace?: Pace
  }
  silenceSeconds?: (typeof BOT_VOICE_SILENCES)[number]
}
export type Tools = { transcription: boolean; translation: boolean }
export type Values = { readAloud: ReadAloud; live: Live; tools: Tools }
export type View<A extends Area> = {
  value: Values[A]
  revision: string
  inherited: boolean
  reserve?: ReadReserveView | null
}
export type Change<A extends Area> = { value: Values[A] | null; ifRevision: string }
export type Saved<A extends Area> = {
  view: View<A>
  before: Values[A] | null
  beforeReserve?: ReadReserveView | null
}
export type Batch<A extends Area> = {
  value: Values[A] | null
  bots: { botId: string; ifRevision: string }[]
}

const FAILURES = [
  'not_found',
  'bot_voice_conflict',
  'bot_voice_invalid',
  'voice_choice_invalid',
  'voice_key_missing',
  'voice_reserve_invalid',
  'voice_reserve_notice_required',
  'account_deletion_pending',
  'failed',
] as const

export type Result<A extends Area> = { botId: string } & (
  ({ ok: true } & Saved<A>) | { ok: false; code: (typeof FAILURES)[number] }
)
export const areaObject = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
export const areaText = (value: unknown, max = 200) =>
  typeof value === 'string' && value.length > 0 && value.length <= max ? value : undefined
export const voiceTone = (value: unknown) => VOICE_TONES.find((tone) => tone === value)
export const voicePace = (value: unknown) => VOICE_PACES.find((pace) => pace === value)
const finite = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined

export const TUNING_NUMBERS = ['speed', 'stability', 'similarity', 'styleExaggeration'] as const
export const readProvider = (value: unknown) => BOT_READ_PROVIDERS.find((name) => name === value)
export const voiceModel = (value: unknown) => (value === null ? null : areaText(value, 100))

function readTuning(input: unknown): ReadTuning {
  const fields = areaObject(input)
  const tone = voiceTone(fields.tone)
  const pace = voicePace(fields.pace)
  const tuning: ReadTuning = { ...(tone && { tone }), ...(pace && { pace }) }

  for (const key of TUNING_NUMBERS) {
    const value = finite(fields[key])

    if (value !== undefined) tuning[key] = value
  }

  return tuning
}

export function parseCloudRead(input: unknown): CloudRead | undefined {
  const fields = areaObject(input)
  const provider = readProvider(fields.provider)
  const model = voiceModel(fields.model)
  const voice = areaText(fields.voice, 100)

  if (!provider || model === undefined || !voice) return undefined
  const tuning = readTuning(fields.tuning)

  return { provider, model, voice, ...(Object.keys(tuning).length > 0 && { tuning }) }
}

function parseReadAloud(input: unknown): ReadAloud | undefined {
  const { enabled, choice } = areaObject(input)

  if (typeof enabled !== 'boolean') return undefined
  if (choice === null) return { enabled, choice }
  const fields = areaObject(choice)

  if (fields.provider === 'device') {
    const voice = areaText(fields.voice)

    return { enabled, choice: { provider: 'device', ...(voice && { voice }) } }
  }
  const cloud = parseCloudRead(choice)

  return cloud && { enabled, choice: cloud }
}

function parseLive(input: unknown): Live | undefined {
  const { enabled, choice, silenceSeconds: rawSilence } = areaObject(input)

  if (typeof enabled !== 'boolean') return undefined
  const silenceSeconds = BOT_VOICE_SILENCES.find((seconds) => seconds === rawSilence)
  const base = { enabled, ...(silenceSeconds && { silenceSeconds }) }

  if (choice === null) return { ...base, choice }
  const fields = areaObject(choice)
  const { provider } = fields
  const model = areaText(fields.model, 100)
  const voice = areaText(fields.voice, 100)

  if ((provider !== 'openai' && provider !== 'google') || !model || !voice) return undefined
  const tone = voiceTone(fields.tone)
  const pace = voicePace(fields.pace)

  return {
    ...base,
    choice: { provider, model, voice, ...(tone && { tone }), ...(pace && { pace }) },
  }
}

function parseTools(input: unknown): Tools | undefined {
  const { transcription, translation } = areaObject(input)

  return typeof transcription === 'boolean' && typeof translation === 'boolean'
    ? { transcription, translation }
    : undefined
}

const decoders: { [A in Area]: (input: unknown) => Values[A] | undefined } = {
  readAloud: parseReadAloud,
  live: parseLive,
  tools: parseTools,
}

export function parseAreaView<A extends Area>(area: A, input: unknown): View<A> | undefined {
  const fields = areaObject(input)
  const revision = areaText(fields.revision, 500)
  const { inherited } = fields
  const value = decoders[area](fields.value)

  return revision && typeof inherited === 'boolean' && value
    ? { revision, inherited, value }
    : undefined
}

export function parseSavedArea<A extends Area>(area: A, input: unknown): Saved<A> | undefined {
  const fields = areaObject(input)
  const view = parseAreaView(area, fields.view)
  const before = fields.before === null ? null : decoders[area](fields.before)

  return view && before !== undefined ? { view, before } : undefined
}

export function parseAreaChange<A extends Area>(area: A, input: unknown): Change<A> | undefined {
  const fields = areaObject(input)
  const ifRevision = areaText(fields.ifRevision, 500)
  const value = fields.value === null ? null : decoders[area](fields.value)

  return ifRevision && value !== undefined ? { value, ifRevision } : undefined
}

export function parseAreaBatch<A extends Area>(area: A, input: unknown): Batch<A> | undefined {
  const fields = areaObject(input)
  const value = fields.value === null ? null : decoders[area](fields.value)

  if (
    value === undefined ||
    !Array.isArray(fields.bots) ||
    !fields.bots.length ||
    fields.bots.length > 50
  )
    return undefined
  const bots = new Map<string, string>()

  for (const row of fields.bots) {
    const fields = areaObject(row)
    const botId = areaText(fields.botId)
    const ifRevision = areaText(fields.ifRevision, 500)

    if (!botId || !ifRevision || bots.has(botId)) return undefined
    bots.set(botId, ifRevision)
  }

  return { value, bots: [...bots].map(([botId, ifRevision]) => ({ botId, ifRevision })) }
}

export function parseAreaResults<A extends Area>(area: A, input: unknown): Map<string, Result<A>> {
  const { results } = areaObject(input)
  const parsed = new Map<string, Result<A>>()

  if (!Array.isArray(results)) return parsed
  for (const entry of results) {
    const fields = areaObject(entry)
    const botId = areaText(fields.botId)

    if (!botId) continue
    if (fields.ok === true) {
      const saved = parseSavedArea(area, fields)

      if (saved) parsed.set(botId, { botId, ok: true, ...saved })
    } else if (fields.ok === false) {
      parsed.set(botId, {
        botId,
        ok: false,
        code: FAILURES.find((code) => code === fields.code) ?? 'failed',
      })
    }
  }

  return parsed
}
