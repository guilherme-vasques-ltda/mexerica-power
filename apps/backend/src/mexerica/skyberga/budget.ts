// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { db } from '@/lib/db'

type Reservation = (charged: number) => Promise<void>
type Counter = { _id: string; units: number; expiresAt: Date }
const DAY_MS = 86_400_000

/** Positive integer nanos of USD avoid rounding races at the cap. */
export function createJevBudget(
  cap: number,
  debit: (key: string, units: number, limit: number, expires: Date) => Promise<boolean>,
) {
  if (!Number.isSafeInteger(cap) || cap <= 0) throw new RangeError('Invalid Jev budget')

  return async (userId: string, units: number, now: Date): Promise<Reservation | null> => {
    if (!Number.isSafeInteger(units) || units < 1 || units > cap) return null
    const day = Math.floor(now.getTime() / DAY_MS)
    const key = JSON.stringify([userId, day])
    const expires = new Date((day + 2) * DAY_MS)

    if (!(await debit(key, units, cap - units, expires))) return null
    let settled = false

    return async (charged) => {
      if (settled) return
      if (!Number.isSafeInteger(charged) || charged < 0 || charged > units)
        throw new RangeError('Invalid Jev charge')
      settled = true
      if (charged < units && !(await debit(key, charged - units, cap, expires)))
        throw new Error('Jev reservation could not be reconciled')
    }
  }
}

export function mongoJevBudget(cap: number) {
  let index: Promise<unknown> | undefined

  return createJevBudget(cap, async (key, units, limit, expiresAt) => {
    const counters = db().collection<Counter>('mexerica_skyberga_jev_budget')

    index ??= counters
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
      .catch((error: unknown) => {
        index = undefined
        throw error
      })
    await index
    if (units > 0) {
      try {
        await counters.updateOne(
          { _id: key },
          { $setOnInsert: { units: 0, expiresAt } },
          { upsert: true },
        )
      } catch (error) {
        if ((error as { code?: number }).code !== 11000) throw error
      }
    }
    const result = await counters.updateOne(
      { _id: key, units: { $lte: limit, $gte: Math.max(0, -units) } },
      { $inc: { units } },
    )

    return result.matchedCount === 1
  })
}
