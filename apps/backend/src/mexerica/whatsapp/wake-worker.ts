// Decides when the bot is woken by its WhatsApp: on each message of a contact it may answer, or
// at most once per interval while there is something new. Nothing here runs the bot: `dispatch`
// does, and until a restricted runtime is proven there is none, so every wake is only recorded.
import { inboxContacts } from './inbox-docs'
import { readSettings } from './settings'
import { advanceWake, claimWake, receivedAfter, releaseWake } from './wake-queue'

import type { NumberStore, WhatsappNumber } from './numbers'
import type { ObjectId } from 'mongodb'

/** What one wake hands the bot: who wrote, by reference only, never the text or the number. */
export type WakeBatch = {
  botId: string
  teamId: string
  ownerId: string
  generation: number
  contactIds: string[]
  messageIds: string[]
}

export type WakeDeps = {
  numbers: Pick<NumberStore, 'all' | 'get'>
  /** The bot's live inbox, or null when it has none. */
  liveInboxId: (botId: string) => Promise<ObjectId | null>
  dispatch?: (batch: WakeBatch) => Promise<unknown>
  now?: () => Date
  log?: (event: string) => void
}

export const WAKE_TICK_MS = 15_000
/** A message is looked at once this old, so one still being stored by another copy is not passed. */
export const WAKE_SETTLE_MS = 5_000
export const WAKE_BATCH_LIMIT = 50

/** Contacts of these messages the bot may answer now: marked in the inbox and on the number. */
export async function eligibleContacts(
  number: WhatsappNumber,
  inboxId: ObjectId,
  contactIds: ObjectId[],
): Promise<string[]> {
  const { power } = readSettings(number.settings)

  if (power === 'view' || !number.replyTo?.length) return []
  const contacts = await inboxContacts()
    .find({ _id: { $in: contactIds }, inboxId, marked: true }, { projection: { _id: 1, group: 1 } })
    .toArray()

  return contacts
    .filter(
      (c) =>
        (!c.group || power === 'reply-groups') && number.replyTo?.includes(c._id.toHexString()),
    )
    .map((c) => c._id.toHexString())
}

const sameAttempt = (a: WhatsappNumber | null, b: WhatsappNumber) =>
  a?.state === 'connected' && a.generation === b.generation && a.ownerId === b.ownerId

/** One look at one bot; true when it handed a batch to `dispatch`. */
export async function wakeBot(deps: WakeDeps, number: WhatsappNumber): Promise<boolean> {
  const now = (deps.now ?? (() => new Date()))()

  if (number.state !== 'connected') return false
  const inboxId = await deps.liveInboxId(number.botId)
  const claim = inboxId && (await claimWake(number.botId, inboxId, now))

  if (!inboxId || !claim) return false
  try {
    const { wake, intervalMinutes } = readSettings(number.settings)

    if (wake === 'interval' && claim.nextWakeAt && claim.nextWakeAt > now) return false
    const upTo = new Date(now.getTime() - WAKE_SETTLE_MS)
    const messages = await receivedAfter(inboxId, claim.cursor, upTo, WAKE_BATCH_LIMIT)
    const last = messages.at(-1)

    if (!last) return false
    // Read again as late as possible: a change of mode, attempt or marks since the list was read.
    const fresh = await deps.numbers.get(number.botId)
    const contactIds = messages
      .map((m) => m.contactId)
      .filter((id, i, all) => all.findIndex((other) => other.equals(id)) === i)
    const eligible =
      fresh && sameAttempt(fresh, number) && readSettings(fresh.settings).wake === wake
        ? await eligibleContacts(fresh, inboxId, contactIds)
        : []
    const nextWakeAt =
      wake === 'interval' ? new Date(now.getTime() + intervalMinutes * 60_000) : null
    const moved = await advanceWake(
      number.botId,
      claim.leaseId,
      { at: last.receivedAt, id: last._id },
      nextWakeAt,
      now,
    )

    // Moved before the bot runs: a wake whose outcome is lost is never repeated.
    if (!moved || wake === 'on-demand' || !eligible.length || !fresh) return false
    if (!deps.dispatch) {
      deps.log?.('whatsapp.wake_recorded')

      return false
    }
    await deps.dispatch({
      botId: number.botId,
      teamId: fresh.teamId,
      ownerId: fresh.ownerId,
      generation: fresh.generation,
      contactIds: eligible,
      messageIds: messages
        .filter((m) => eligible.includes(m.contactId.toHexString()))
        .map((m) => m._id.toHexString()),
    })

    return true
  } finally {
    await releaseWake(number.botId, claim.leaseId)
  }
}

/** One pass over every linked number; a failure with one bot never stops the others. */
export async function wakeTick(deps: WakeDeps): Promise<void> {
  for await (const number of deps.numbers.all()) {
    await wakeBot(deps, number).catch(() => deps.log?.('whatsapp.wake_failed'))
  }
}

/** Runs `wakeTick` on a timer for this server copy; returns how to stop it. */
export function startWakeWorker(deps: WakeDeps): () => void {
  let running = false
  const timer = setInterval(() => {
    if (running) return
    running = true
    void wakeTick(deps).finally(() => {
      running = false
    })
  }, WAKE_TICK_MS)

  timer.unref?.()

  return () => clearInterval(timer)
}
