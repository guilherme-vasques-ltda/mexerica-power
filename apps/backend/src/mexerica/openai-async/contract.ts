import { z } from 'zod'

export const MODEL = 'gpt-5.4-mini-2026-03-17'
export const MAX_INPUT_BYTES = 4096
export const MAX_OUTPUT_TOKENS = 1024
export const MAX_BATCH_ITEMS = 8
export const HOUR = 60 * 60 * 1000
export const RETENTION_MS = 7 * 24 * HOUR
export const ARTIFACT_SECONDS = 2 * 24 * 60 * 60
export const MAX_RESULT_BYTES = 64 * 1024
export const idSchema = z
  .string()
  .uuid()
  .regex(/^[a-f0-9-]+$/u)
export const remoteId = z
  .string()
  .max(128)
  .regex(/^(?:resp_|batch_|file[-_])[a-z0-9_-]+$/iu)

export const submission = z
  .object({
    id: idSchema,
    kind: z.enum(['response', 'batch']),
    input: z.array(z.string().min(1).max(MAX_INPUT_BYTES)).min(1).max(MAX_BATCH_ITEMS),
    apiKey: z.string().regex(/^sk-[a-z0-9_-]{16,397}$/iu),
    maxCostMicros: z.number().int().positive().max(10_000_000),
    acceptProviderRetention: z.literal(true),
  })
  .strict()
  .refine(
    ({ kind, input }) =>
      (kind === 'batch' || input.length === 1) &&
      input.every((text) => Buffer.byteLength(text) <= MAX_INPUT_BYTES),
  )

export type Submission = z.infer<typeof submission>

// Upper bound at the published undiscounted rate, even if the full context is billed.
// No tools, external inputs, cache-write tier, or premium service tier are enabled.
export const MAX_COST_MICROS_PER_ITEM = Math.ceil(400_000 * 0.75 + MAX_OUTPUT_TOKENS * 4.5)

export const capabilitiesV1 = {
  version: 1,
  model: MODEL,
  maxInputBytes: MAX_INPUT_BYTES,
  maxOutputTokens: MAX_OUTPUT_TOKENS,
  maxBatchItems: MAX_BATCH_ITEMS,
  maxCostMicrosPerItem: MAX_COST_MICROS_PER_ITEM,
  availableForSeconds: RETENTION_MS / 1000,
} as const

export type Outcome = 'completed' | 'partial' | 'failed' | 'cancelled' | 'uncertain'
export type ResultItem = {
  index: number
  status: 'completed' | 'partial' | 'unavailable'
  text?: string
}
export const terminal = new Set(['completed', 'incomplete', 'failed', 'cancelled', 'expired'])
