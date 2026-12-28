// How much a person may write in the support chat, counted beside the report card's own limit.
import { supportQuotas } from '../support-tickets/store'

export const TICKETS_PER_DAY = 10
export const MESSAGES_PER_10_MINUTES = 20
const DAY_MS = 86_400_000

let indexed: Promise<unknown> | null = null

function ensureIndexes(): Promise<unknown> {
  indexed ??= supportQuotas()
    .createIndex({ lastAt: 1 }, { expireAfterSeconds: DAY_MS / 1000 })
    .catch((error: unknown) => {
      indexed = null
      throw error
    })

  return indexed
}

/**
 * Counts one more of `kind` for the person, or refuses it past `max` in the window. Counting and
 * taking are one write, so requests sent together cannot pass the limit together.
 */
async function takeAllowance(
  userId: string,
  kind: 'chatTickets' | 'chatMessages',
  max: number,
  windowMs: number,
  now: Date,
): Promise<boolean> {
  await ensureIndexes()
  const cond = { $gt: ['$$this', new Date(now.getTime() - windowMs)] }
  const recent = { $filter: { input: { $ifNull: [`$${kind}`, []] }, cond } }

  await supportQuotas().updateOne(
    { _id: userId },
    { $setOnInsert: { sent: [], lastAt: now } },
    { upsert: true },
  )
  const { modifiedCount } = await supportQuotas().updateOne(
    { _id: userId, $expr: { $lt: [{ $size: recent }, max] } },
    [{ $set: { [kind]: { $concatArrays: [recent, [now]] }, lastAt: now } }],
  )

  return modifiedCount === 1
}

/** Takes one new conversation from the person's allowance; false past it. */
export const takeTicket = (userId: string, now: Date) =>
  takeAllowance(userId, 'chatTickets', TICKETS_PER_DAY, DAY_MS, now)

/** Takes one message from the person's allowance; false past it. */
export const takeMessage = (userId: string, now: Date) =>
  takeAllowance(userId, 'chatMessages', MESSAGES_PER_10_MINUTES, 10 * 60_000, now)
