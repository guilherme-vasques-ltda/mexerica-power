import { AsyncLocalStorage } from 'node:async_hooks'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'

export const responsesAttachmentMeta = 'mexerica/responsesAttachments'
export const responsesAttachmentsEnabled = () => config.mexericaEngineEnabled

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u

type Intent = { version: 1; receipt: string; turnId: string }
type Relay = {
  intent: Intent | null
  forwarded: boolean
  onCoverage: (coverage: unknown[]) => void
}
const relay = new AsyncLocalStorage<Relay>()
const whole = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
const pdfRange = z.object({
  kind: z.literal('pdf'),
  firstPage: whole,
  lastPage: whole,
  pageCount: whole,
})
const audioRange = z.object({
  kind: z.literal('audio'),
  startMs: whole,
  endMs: whole,
  durationMs: whole,
})
const excerpt = z.string().max(300)
const evidence = z.union([
  z.object({ kind: z.literal('pdf'), page: whole, excerpt }),
  z.object({ kind: z.literal('audio'), startMs: whole, endMs: whole, excerpt }),
])
const videoCoverage = z
  .object({
    id: z.string().regex(uuid),
    status: z.enum(['partial', 'unknown']),
    video: z.object({
      mode: z.enum(['native', 'frames', 'omitted']),
      durationMs: z.number().int().min(1).max(60_000),
      atMs: z.array(whole).max(12),
    }),
  })
  .refine(({ video, status }) => {
    const { mode, durationMs, atMs } = video

    return mode === 'frames'
      ? status === 'partial' &&
          atMs.length > 0 &&
          atMs.every((ms, index) => ms < durationMs && ms > (atMs[index - 1] ?? -1))
      : atMs.length === 0 && status === (mode === 'native' ? 'unknown' : 'partial')
  })
const coverageFrame = z.object({
  version: z.literal(1),
  coverage: z
    .array(
      z.union([
        z.object({
          id: z.string().max(200),
          submitted: z.union([pdfRange, audioRange]),
          status: z.enum(['partial', 'unknown']),
          evidence: z.array(evidence).max(64),
        }),
        videoCoverage,
      ]),
    )
    .max(4),
})

export const attachmentsUnavailable = () =>
  new AppError(409, 'runtime_unavailable', 'The AI is unavailable.')

export function hasLegacyResponsesMedia(
  messages: readonly { parts: readonly { type: string }[] }[],
) {
  return messages.some(({ parts }) =>
    parts.some(
      ({ type }) => type === 'file' || type === 'data-attachment' || type === 'transfer-upload',
    ),
  )
}

export function responsesAttachmentIntent(
  raw: string | undefined,
  freshSignedInTurn: boolean,
  enabled = responsesAttachmentsEnabled(),
): Intent | null {
  if (raw === undefined) return null
  if (!enabled || !freshSignedInTurn || raw.length > 256) throw attachmentsUnavailable()
  try {
    const { version, receipt, turnId } = JSON.parse(raw) as Partial<Intent>

    if (
      version === 1 &&
      typeof receipt === 'string' &&
      uuid.test(receipt) &&
      typeof turnId === 'string' &&
      uuid.test(turnId)
    )
      return { version, receipt, turnId }
  } catch {
    throw attachmentsUnavailable()
  }
  throw attachmentsUnavailable()
}

export function relayResponsesAttachments<T>(
  intent: Intent | null,
  onCoverage: (coverage: unknown[]) => void,
  launch: () => T,
): T {
  return intent ? relay.run({ intent, forwarded: false, onCoverage }, launch) : launch()
}

export const responsesAttachmentTurn = () => Boolean(relay.getStore())

export const withoutResponsesAttachments = <T>(start: () => T): T => relay.exit(start)

export function takeResponsesAttachmentMeta(provider: string | undefined) {
  const active = relay.getStore()

  if (!active) return {}
  if (!active.intent || provider !== 'mexerica-engine') throw attachmentsUnavailable()
  const meta = { [responsesAttachmentMeta]: active.intent }

  active.intent = null
  active.forwarded = true

  return meta
}

/** A reply cut at its length limit still read the files. */
const COVERED = new Set(['end_turn', 'max_tokens'])

export function emitResponsesAttachmentCoverage(result: Record<string, unknown>) {
  const active = relay.getStore()

  if (!active?.forwarded || !COVERED.has(String(result.stopReason))) return
  active.forwarded = false
  const value = (result._meta as Record<string, unknown> | undefined)?.[responsesAttachmentMeta]
  const parsed = coverageFrame.safeParse(value)

  if (parsed.success) active.onCoverage(parsed.data.coverage)
}
