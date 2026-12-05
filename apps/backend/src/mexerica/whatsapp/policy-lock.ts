import { randomUUID } from 'node:crypto'

import { whatsappNumberCollection } from './numbers'

import type { WhatsappNumber } from './numbers'

/** Longer than any change takes; an entry older than this was left by a request that died. */
export const POLICY_CHANGE_MS = 60_000

/** Whether a change of who the bot may answer is under way on this number. */
export function policyBusy(number: Pick<WhatsappNumber, 'policyBusy'>, now = Date.now()): boolean {
  return (number.policyBusy ?? []).some((entry) => entry.at.getTime() > now - POLICY_CHANGE_MS)
}

/**
 * Runs a change of the bot's contacts (marking, deleting) so a reply never reads it half done:
 * the number shows it under way before the change, and a new `policyRev` once it is over. A reply
 * reads the number, the chat, then the number again, and goes only with both reads equal and
 * nothing under way.
 */
export async function changingPolicy<T>(botId: string, change: () => Promise<T>): Promise<T> {
  const id = randomUUID()
  const at = new Date()
  const numbers = whatsappNumberCollection()

  await numbers.updateOne(
    { _id: botId },
    { $pull: { policyBusy: { at: { $lt: new Date(at.getTime() - POLICY_CHANGE_MS) } } } },
  )
  await numbers.updateOne({ _id: botId }, { $push: { policyBusy: { id, at } } })
  try {
    return await change()
  } finally {
    await numbers.updateOne(
      { _id: botId },
      { $pull: { policyBusy: { id } }, $inc: { policyRev: 1 } },
    )
  }
}
