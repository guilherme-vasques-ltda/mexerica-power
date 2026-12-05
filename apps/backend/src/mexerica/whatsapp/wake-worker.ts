// Decides when the bot is woken by its WhatsApp: on each message of a contact it may answer, or
// at most once per interval while there is something new. Nothing here runs the bot: `dispatch`
// does, and until a restricted runtime is proven there is none, so every wake is only recorded.
import { inboxContacts } from './inbox-docs'
import { readSettings } from './settings'
import {
  claimWake,
  releaseWake,
  renewWake,
  setNextWake,
  takeWakes,
  WAKE_LEASE_MS,
} from './wake-queue'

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
  /**
   * Runs the bot for one batch. It must stop the turn once `signal` aborts: the lease was lost
   * and another copy may wake the bot.
   */
  dispatch?: (batch: WakeBatch, signal: AbortSignal) => Promise<unknown>
  now?: () => Date
  log?: (event: string) => void
  renewEveryMs?: number
}

export const WAKE_TICK_MS = 15_000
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
    .filter((c) => !c.group || power === 'reply-groups')
    .map((c) => c._id.toHexString())
    .filter((id) => number.replyTo?.includes(id))
}

const sameAttempt = (a: WhatsappNumber | null, b: WhatsappNumber): a is WhatsappNumber =>
  a?.state === 'connected' && a.generation === b.generation && a.ownerId === b.ownerId

/** One look at one bot; true when it handed a batch to `dispatch`. */
export async function wakeBot(deps: WakeDeps, number: WhatsappNumber): Promise<boolean> {
  const now = () => (deps.now ?? (() => new Date()))()

  if (number.state !== 'connected') return false
  const inboxId = await deps.liveInboxId(number.botId)
  const claim = inboxId && (await claimWake(number.botId, now()))

  if (!inboxId || !claim) return false
  try {
    const fresh = await deps.numbers.get(number.botId)

    if (!sameAttempt(fresh, number)) return false
    const { wake, intervalMinutes } = readSettings(fresh.settings)

    if (wake === 'interval' && claim.nextWakeAt && claim.nextWakeAt > now()) return false
    // Taken before the bot runs: a wake whose outcome is lost is never repeated.
    const taken = await takeWakes(inboxId, claim.leaseId, WAKE_BATCH_LIMIT)

    if (!taken.length) return false
    if (wake === 'interval') {
      await setNextWake(
        number.botId,
        claim.leaseId,
        new Date(now().getTime() + intervalMinutes * 60_000),
        now(),
      )
    }
    // Asked for by this attempt only; and nothing while the owner wants no wakes.
    const mine = taken.filter((m) => m.wake?.generation === fresh.generation)
    const contactIds = mine
      .map((m) => m.contactId)
      .filter((id, i, all) => all.findIndex((other) => other.equals(id)) === i)
    const eligible =
      wake === 'on-demand' || !mine.length ? [] : await eligibleContacts(fresh, inboxId, contactIds)

    if (!eligible.length) return false
    if (!deps.dispatch) {
      deps.log?.('whatsapp.wake_recorded')

      return false
    }
    const batch: WakeBatch = {
      botId: number.botId,
      teamId: fresh.teamId,
      ownerId: fresh.ownerId,
      generation: fresh.generation,
      contactIds: eligible,
      messageIds: mine
        .filter((m) => eligible.includes(m.contactId.toHexString()))
        .map((m) => m._id.toHexString()),
    }

    await whileLeased(deps, number.botId, claim.leaseId, (signal) => deps.dispatch!(batch, signal))

    return true
  } finally {
    await releaseWake(number.botId, claim.leaseId)
  }
}

/** Runs `work` while renewing the lease; aborts it as soon as the lease is lost. */
async function whileLeased<T>(
  deps: WakeDeps,
  botId: string,
  leaseId: string,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const stop = new AbortController()
  const timer = setInterval(
    () => {
      void renewWake(botId, leaseId, (deps.now ?? (() => new Date()))()).then(
        (held) => held || stop.abort(),
        () => stop.abort(),
      )
    },
    deps.renewEveryMs ?? WAKE_LEASE_MS / 4,
  )

  timer.unref?.()
  try {
    return await work(stop.signal)
  } finally {
    clearInterval(timer)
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
