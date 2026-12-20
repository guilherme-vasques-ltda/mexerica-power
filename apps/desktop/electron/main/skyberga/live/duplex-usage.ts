// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { LIVE_RATES } from '../../../../../../packages/skyberga/src/v1.4.ts'

const fields = {
  audioSeconds: 'total_audio_seconds',
  videoSeconds: 'total_audio_video_seconds',
  input: 'total_input_tokens',
  cached: 'total_cached_tokens',
  output: 'total_output_tokens',
  thought: 'total_thought_tokens',
  toolInput: 'total_tool_use_tokens',
} as const
const modalities: Partial<Record<Field, string>> = {
  input: 'input_tokens_by_modality',
  cached: 'cached_tokens_by_modality',
  output: 'output_tokens_by_modality',
  toolInput: 'tool_use_tokens_by_modality',
} as const

type Field = keyof typeof fields
type Totals = Record<Field, number>
export type DuplexUsage = Partial<Totals>
const entries = Object.entries(fields) as [Field, string][]

const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
const counter = (value: unknown): value is number =>
  typeof value === 'number' && value >= 0 && value <= 2_147_483_647

function textCount(value: unknown): number | undefined {
  if (!Array.isArray(value)) return undefined
  let total = 0

  for (const source of value) {
    const entry = record(source)

    if (
      typeof entry?.modality !== 'string' ||
      !Number.isSafeInteger(entry.tokens) ||
      !counter(entry.tokens)
    )
      return undefined
    if (entry.modality.toLowerCase() === 'text') total += entry.tokens
  }

  return counter(total) ? total : undefined
}

export function parseDuplexUsage(value: unknown): DuplexUsage | undefined {
  const source = record(value)
  const usage: DuplexUsage = {}

  if (!source) return undefined
  for (const [field, wire] of entries) {
    const modality = modalities[field]
    const count =
      modality && source[modality] !== undefined ? textCount(source[modality]) : source[wire]

    if (
      counter(count) &&
      (field === 'audioSeconds' || field === 'videoSeconds' || Number.isSafeInteger(count))
    )
      usage[field] = count
  }

  return Object.keys(usage).length ? usage : undefined
}

export function duplexBillingEvent(message: Record<string, unknown>, interactionId: string) {
  const type = message.event_type
  const final = type === 'interaction.completed' || type === 'interaction.cancelled'

  if (!final && type !== 'interaction.status_update') return null
  const interaction = record(message.interaction)
  const id = message.interaction_id ?? interaction?.id

  if (id !== undefined && id !== interactionId) return null

  return { final, usage: parseDuplexUsage(message.usage ?? interaction?.usage) }
}

const voicePerSecond = LIVE_RATES.gemini_duplex.voice / 60
const videoPerSecond = LIVE_RATES.gemini_duplex.both / 60
const thoughtOutput = 7.5
const usageMs = ({ audioSeconds, videoSeconds }: Totals) => (audioSeconds + videoSeconds) * 1000
const reasoningCost = ({ input, cached, output, thought, toolInput }: Totals) => {
  const hit = Math.min(input, cached)

  return (input - hit + toolInput) * 1.5 + hit * 0.075 + (output + thought) * thoughtOutput
}

export const DUPLEX_USAGE_TIMEOUT_MS = 20_000
export const duplexReserve = (perMinute: number, tickMs: number) =>
  Math.ceil((perMinute * (DUPLEX_USAGE_TIMEOUT_MS + tickMs)) / 60_000 + 4096 * thoughtOutput)

export function createDuplexUsage(since: number) {
  const totals: Totals = {
    audioSeconds: 0,
    videoSeconds: 0,
    input: 0,
    cached: 0,
    output: 0,
    thought: 0,
    toolInput: 0,
  }
  let observedAt = since
  let final = false

  return {
    update(usage: DuplexUsage, terminal: boolean, now: number) {
      const before = usageMs(totals)

      for (const [field] of entries) {
        const value = usage[field]

        if (value !== undefined && value > totals[field]) totals[field] = value
      }
      if (usageMs(totals) > before) observedAt = now
      if (terminal && (usage.audioSeconds !== undefined || usage.videoSeconds !== undefined))
        final = true
    },
    expired: (now: number) => !final && now - observedAt >= DUPLEX_USAGE_TIMEOUT_MS,
    cost(elapsedMs: number, tailCost: (ms: number) => number) {
      return Math.ceil(
        totals.audioSeconds * voicePerSecond +
          totals.videoSeconds * videoPerSecond +
          reasoningCost(totals) +
          (final ? 0 : tailCost(Math.max(0, elapsedMs - usageMs(totals)))),
      )
    },
  }
}
