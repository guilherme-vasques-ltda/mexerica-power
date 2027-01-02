import { z } from 'zod'

const label = z.string().trim().min(1).max(80)
const quantity = z.number().int().min(0).max(1_000_000)

export const stockConditionBody = z
  .object({
    item: label,
    variant: label,
    minimum: quantity.min(1),
    expiresAt: z.string().datetime(),
  })
  .strict()
export const stockRecordBody = {
  sourceId: z.string().uuid(),
  revision: z
    .number()
    .int()
    .nonnegative()
    .max(Number.MAX_SAFE_INTEGER - 1),
  available: quantity,
}

export type StockTerms = z.infer<typeof stockConditionBody>
export type StockRecord = {
  revision: number
  observedAt: string
  available: number
  episode?: string
}
export type StockCondition = StockTerms & {
  sourceId: string
  peer: string
  startedAt: string
  record?: StockRecord
}
export type StockProof = Omit<StockTerms, 'expiresAt'> &
  Omit<StockRecord, 'episode'> & { source: 'private-stock'; sourceId: string; episode: string }

const PROOF_AGE_MS = 24 * 60 * 60 * 1_000

export function stockTerms({ item, variant, minimum, expiresAt }: StockCondition): StockTerms {
  return { item, variant, minimum, expiresAt }
}

/** An initial record is a baseline. Restoring stock after zero starts a new occurrence. */
export function observeStock(condition: StockCondition, available: number, now: Date): StockRecord {
  const prior = condition.record
  const episode = available > 0 && (prior?.available === 0 ? crypto.randomUUID() : prior?.episode)

  return {
    revision: (prior?.revision ?? 0) + 1,
    observedAt: now.toISOString(),
    available,
    ...(episode ? { episode } : {}),
  }
}

export function activeStock(condition: StockCondition, now: Date) {
  return now.getTime() < Date.parse(condition.expiresAt)
}

export function eligibleStock(condition: StockCondition, now: Date): StockProof | undefined {
  const record = condition.record

  if (!record?.episode || record.available < condition.minimum || !activeStock(condition, now))
    return
  const observed = Date.parse(record.observedAt)
  const age = now.getTime() - observed

  if (!(observed > Date.parse(condition.startedAt) && age >= 0 && age < PROOF_AGE_MS)) return

  return {
    source: 'private-stock',
    sourceId: condition.sourceId,
    item: condition.item,
    variant: condition.variant,
    minimum: condition.minimum,
    ...record,
    episode: record.episode,
  }
}
