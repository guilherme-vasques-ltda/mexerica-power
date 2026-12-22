// Decides when the bot is woken by its WhatsApp: on each message of a contact it may answer, or
// at most once per interval while there is something new. A wake is recorded on its messages;
// only with `runTurn` (the restricted runtime, wake-turn.ts) is the bot run for it, and the
// wake's lease then passes to that turn, which holds it until the turn ends.
import { inboxContacts } from './inbox-docs'
import { readSettings } from './settings'
import {
  claimWake,
  releaseWake,
  reserveWakes,
  setNextWake,
  settleWakes,
  unreserveWakes,
  wakeStates,
} from './wake-queue'

import type { NumberStore, WhatsappNumber } from './numbers'
import type { Suspension } from './suspension'
import type { PendingWake } from './wake-queue'
import type { ObjectId } from 'mongodb'

/** What one wake would hand the bot: who wrote, by reference only, never the text or number. */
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
  /** True while the plugin platform has this number switched off: the bot is not woken. */
  suspended?: Suspension
  /** Runs the bot for a recorded wake, under the wake's lease; absent, a wake is only recorded. */
  runTurn?: (batch: WakeBatch, leaseId: string) => Promise<unknown>
  /** True while the bot should not be woken yet: a transcript it would read is on its way. */
  holdFor?: (botId: string, now: Date) => Promise<boolean>
  now?: () => Date
  log?: (event: string) => void
}

export const WAKE_TICK_MS = 15_000
export const WAKE_BATCH_LIMIT = 50
/** The longest the oldest waiting message waits for a transcript before the bot is woken. */
export const MAX_HOLD_MS = 60_000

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

/** The batch from what a look reserved, or null when none of it may wake the bot now. */
async function batchOf(
  number: WhatsappNumber,
  inboxId: ObjectId,
  taken: PendingWake[],
): Promise<WakeBatch | null> {
  if (readSettings(number.settings).wake === 'on-demand') return null
  // Asked for by this attempt of the number only.
  const mine = taken.filter((m) => m.wake?.generation === number.generation)
  const contactIds = mine
    .map((m) => m.contactId)
    .filter((id, i, all) => all.findIndex((other) => other.equals(id)) === i)
  const eligible = mine.length ? await eligibleContacts(number, inboxId, contactIds) : []

  if (!eligible.length) return null

  return {
    botId: number.botId,
    teamId: number.teamId,
    ownerId: number.ownerId,
    generation: number.generation,
    contactIds: eligible,
    messageIds: mine
      .filter((m) => eligible.includes(m.contactId.toHexString()))
      .map((m) => m._id.toHexString()),
  }
}

/** Lets the lease go; a number retired meanwhile had its wake record erased, so none is left behind. */
async function letGo(deps: WakeDeps, botId: string, leaseId: string) {
  if (await deps.numbers.get(botId).then(Boolean, () => true)) await releaseWake(botId, leaseId)
  else await wakeStates().deleteOne({ _id: botId, 'lease.id': leaseId })
}

/** One look at one bot: the wake it records, or null. Each message is decided once. */
export async function wakeBot(deps: WakeDeps, number: WhatsappNumber): Promise<WakeBatch | null> {
  const clock = deps.now ?? (() => new Date())
  const now = clock()

  if (number.state !== 'connected' || (await deps.suspended?.(number))) return null
  const inboxId = await deps.liveInboxId(number.botId)
  const claim = inboxId && (await claimWake(number.botId, now))

  if (!inboxId || !claim) return null
  let reserved: ObjectId[] = []
  let handedOff = false

  try {
    const fresh = await deps.numbers.get(number.botId)

    if (!sameAttempt(fresh, number) || (await deps.suspended?.(fresh))) return null
    const { wake, intervalMinutes } = readSettings(fresh.settings)

    if (wake === 'interval' && claim.nextWakeAt && claim.nextWakeAt > now) return null
    const taken = await reserveWakes(inboxId, claim.leaseId, WAKE_BATCH_LIMIT, now)

    reserved = taken.map((m) => m._id)
    if (!taken.length) return null
    // A transcript on its way is waited for, at most a minute from the oldest message waiting.
    const waited = now.getTime() - taken[0]!.receivedAt.getTime()

    if (waited < MAX_HOLD_MS && (await deps.holdFor?.(number.botId, now))) return null
    const batch = await batchOf(fresh, inboxId, taken)
    const inBatch = new Set(batch?.messageIds ?? [])
    const [wakes, dropped] = [
      reserved.filter((id) => inBatch.has(id.toHexString())),
      reserved.filter((id) => !inBatch.has(id.toHexString())),
    ]

    // The period starts before the messages are settled: a failure in between delays them, never
    // loses them. A look that lost its lease stops here and gives its reservation back.
    if (
      batch &&
      wake === 'interval' &&
      !(await setNextWake(
        number.botId,
        claim.leaseId,
        new Date(clock().getTime() + intervalMinutes * 60_000),
        clock(),
      ))
    )
      return null
    const settled = new Set((await settleWakes(wakes, dropped, claim.leaseId, clock)).map(String))

    reserved = []
    const kept = taken.filter((m) => settled.has(String(m._id)))
    const recorded = batch && {
      ...batch,
      contactIds: batch.contactIds.filter((id) =>
        kept.some((m) => m.contactId.toHexString() === id),
      ),
      messageIds: batch.messageIds.filter((id) => settled.has(id)),
    }

    if (!recorded?.messageIds.length) return null
    deps.log?.('whatsapp.wake_recorded')
    if (deps.runTurn) {
      handedOff = true
      void deps
        .runTurn(recorded, claim.leaseId)
        .catch(() => deps.log?.('whatsapp.turn_failed'))
        .finally(() => letGo(deps, number.botId, claim.leaseId).catch(() => {}))
    }

    return recorded
  } finally {
    if (reserved.length) await unreserveWakes(reserved, claim.leaseId).catch(() => {})
    if (!handedOff) await letGo(deps, number.botId, claim.leaseId)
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
