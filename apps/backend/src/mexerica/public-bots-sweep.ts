import { guestOf } from '@/lib/agent/db/bot-guests'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { logError, logEvent } from '@/lib/observability'

import { publicBotsEnabled } from './public-bots'
import { endBy, nextSweepCycle, offState } from './public-bots-state'

import type { ReleasedSpan } from './public-bots-state'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { Collection } from 'mongodb'

const FIRST_SWEEP_MS = 30_000
const SWEEP_EVERY_MS = 5 * 60_000
const NOTE_RETRY_MS = 2_000

/**
 * The earliest time public Bots were off without a pause, this process's start at the latest.
 * A restart, or a sweep that failed before, keeps the earlier time.
 */
export async function publicBotsOffSince(started: Date): Promise<Date> {
  const kept = await offState().findOneAndUpdate(
    { _id: 'off' },
    { $setOnInsert: { since: started } },
    { upsert: true, returnDocument: 'after' },
  )

  // Off again before a release was finished: guests stay shut until a new one, in a new cycle.
  await offState().updateOne(
    { _id: 'off', $or: [{ releasedAt: { $exists: true } }, { cycle: { $exists: true } }] },
    { $unset: { releasedAt: '', cycle: '' } },
  )
  if (kept?.since && kept.since <= started) return kept.since
  await offState().updateOne({ _id: 'off', since: { $gt: started } }, { $set: { since: started } })

  return (await offState().findOne({ _id: 'off' }))?.since ?? started
}

/** A chat's guests as the sweep sees them: `guestCycle` is the last sweep cycle that wrote it. */
type GuestChat = AgentConversation & { guestCycle?: number }
const guestChats = () => agentConversations() as unknown as Collection<GuestChat>

const GUARDED = [
  'guestSpans',
  'participantIds',
  'agentSessionIds',
  'guestAgentIds',
  'guestCycle',
] as const

/** A filter matching the chat only while these fields are still as read. */
const unchanged = (chat: Pick<GuestChat, (typeof GUARDED)[number]>) =>
  Object.fromEntries(
    GUARDED.map((field) => [
      field,
      chat[field] === undefined ? { $exists: false } : { $not: { $ne: chat[field] } },
    ]),
  )

type Pass = {
  /**
   * The sweep cycle. Cutting, it writes only chats an earlier cycle wrote last, and marks each one
   * it writes; reopening, only chats it marked itself, so a pass from an older cycle writes none.
   */
  cycle: number
  /** Every span its owner may read ends here; one a server still on opened later ends where it began. */
  cutAt?: Date
  /** Public Bots off: a Bot a teammate brought into a chat without its owner leaves it. */
  drop?: boolean
  /**
   * Released at this time: each guest still in a chat with no open span opens one from the next
   * post the chat numbers, read and kept in the same write.
   */
  reopenFrom?: Date
}

/**
 * The number the chat gives its next post: above its count and every post stored, read after the
 * chat so a post stored meanwhile is counted; the write that keeps it holds the count as read.
 */
async function nextPostIndex(
  chat: Pick<AgentConversation, 'sessionId' | 'userId' | 'messageCount'>,
) {
  const [last] = await agentMessages()
    .find({ sessionId: chat.sessionId, userId: chat.userId }, { projection: { index: 1 } })
    .sort({ index: -1 })
    .limit(1)
    .toArray()

  return Math.max(chat.messageCount ?? 0, (last?.index ?? -1) + 1)
}

/**
 * One change to every chat with guest spans. Off, a guest whose owner is in the chat stays, and
 * leaves on a later sweep once they are gone. What the Bot itself reads is held to the same spans,
 * so nothing posted while they were off reaches it later. Returns how many Bots left.
 */
async function cutGuestSpans({ cycle, cutAt, drop = false, reopenFrom }: Pass): Promise<number> {
  const chats = await guestChats()
    .find(
      {
        kind: 'channel',
        'guestSpans.0': { $exists: true },
        ...(reopenFrom ? {} : { $nor: [{ guestCycle: { $gte: cycle } }] }),
      },
      {
        projection: {
          sessionId: 1,
          userId: 1,
          participantIds: 1,
          agentSessionIds: 1,
          guestAgentIds: 1,
          guestSpans: 1,
          guestCycle: 1,
          messageCount: 1,
          leadAgentSessionId: 1,
        },
      },
    )
    .toArray()
  const ids = drop ? [...new Set(chats.flatMap((chat) => chat.guestAgentIds ?? []))] : []
  const owners = new Map(
    (
      await agentConversations()
        .find({ sessionId: { $in: ids } }, { projection: { sessionId: 1, userId: 1 } })
        .toArray()
    ).map((bot) => [bot.sessionId, bot.userId]),
  )
  let dropped = 0
  let changed = 0

  for (const chat of chats) {
    // Reopening, a chat a newer cycle wrote waits for it; one no cut marked gained its guests since.
    if (reopenFrom && chat.guestCycle !== cycle) {
      if ((chat.guestCycle ?? 0) > cycle) changed++
      continue
    }
    const leaving = (drop ? (chat.guestAgentIds ?? []) : []).filter((id) => {
      const owner = owners.get(id)

      return !owner || guestOf(chat, id, owner)
    })
    const cut = (chat.guestSpans ?? []).map((span) =>
      cutAt ? { ...span, to: endBy(span, cutAt) } : span,
    )
    const reopening = reopenFrom
      ? (chat.guestAgentIds ?? []).filter(
          (id) =>
            chat.agentSessionIds?.includes(id) &&
            !cut.some((span) => span.agentSessionId === id && !span.to),
        )
      : []
    const fromIndex = reopening.length ? await nextPostIndex(chat) : 0
    const reopened: ReleasedSpan[] = reopening.map((agentSessionId) => ({
      agentSessionId,
      from: reopenFrom!,
      fromIndex,
    }))
    const spans = [...cut, ...reopened]
    const lead = chat.leadAgentSessionId && leaving.includes(chat.leadAgentSessionId)
    const moved =
      reopened.length > 0 ||
      cut.some((span, at) => span.to?.getTime() !== chat.guestSpans?.[at]?.to?.getTime())

    // Cutting marks every chat, so an older cycle's reopening finds none it may write.
    if (reopenFrom && !moved) continue

    // Only over the chat as read: one changed meanwhile waits for the next pass.
    const written = await guestChats().updateOne(
      {
        sessionId: chat.sessionId,
        ...unchanged(chat),
        ...(reopened.length ? { messageCount: chat.messageCount } : {}),
      },
      {
        $set: { guestSpans: spans, guestCycle: cycle },
        ...(leaving.length
          ? {
              $pull: {
                agentSessionIds: { $in: leaving },
                guestAgentIds: { $in: leaving },
              },
            }
          : {}),
        ...(lead ? { $unset: { leadAgentSessionId: '' } } : {}),
      },
    )

    if (!written.matchedCount) changed++
    else dropped += leaving.length
  }
  // Back on, public Bots stay shut until every chat is cut.
  if (changed) throw new Error(`${changed} chats changed during the public Bots sweep`)

  return dropped
}

/**
 * With public Bots off since `offSince`, ends every span its owner may read there and takes
 * guests out of chats without their owner. Turned on again later, nothing posted while they were
 * off reaches the Bot or its owner.
 */
export async function dropGuestBotsWhileOff(offSince: Date): Promise<number> {
  if (publicBotsEnabled()) return 0

  return cutGuestSpans({ cycle: await nextSweepCycle(), cutAt: offSince, drop: true })
}

/**
 * The release since `since` with its cycle, one for every server racing to release them. A
 * release noted without a cycle starts again in one.
 */
async function releaseCycle(since: Date) {
  await offState().updateOne(
    { _id: 'off', since, cycle: { $exists: false } },
    { $set: { cycle: await nextSweepCycle() }, $unset: { releasedAt: '' } },
  )

  return offState().findOne({ _id: 'off', since })
}

/**
 * One pass: off, sweeps from the time they went off. On, ends every span at that time first, then
 * releases guests at the database's time, opens their spans only after it, and only then forgets
 * it. Every step is tied to one cycle, so a pass from an earlier one changes nothing. Nothing
 * posted before the release is ever readable.
 */
export async function sweepPublicBots(started: Date): Promise<number> {
  if (!publicBotsEnabled()) return dropGuestBotsWhileOff(await publicBotsOffSince(started))
  const state = await offState().findOne({ _id: 'off' })

  if (!state) return 0
  const { since } = state
  const release = state.cycle ? state : await releaseCycle(since)
  const cycle = release?.cycle

  if (!cycle) return 0
  if (!release.releasedAt) {
    await cutGuestSpans({ cycle, cutAt: since })
    const noted = await offState().updateOne(
      { _id: 'off', since, cycle, releasedAt: { $exists: false } },
      { $currentDate: { releasedAt: true } },
    )

    if (!noted.matchedCount) return 0
  }
  const released = (await offState().findOne({ _id: 'off', since, cycle }))?.releasedAt

  if (!released) return 0
  // Only posts written after the release the database confirmed.
  await cutGuestSpans({ cycle, reopenFrom: new Date(released.getTime() + 1) })
  await offState().deleteOne({ _id: 'off', since, cycle, releasedAt: released })

  return 0
}

/**
 * Off, notes at once when public Bots went off, retrying until it is kept. Then sweeps shortly
 * after this server starts and again every few minutes, so a failed pass, an owner who left a
 * chat later, or a guest another server still running with public Bots on let in is caught on
 * the next one.
 */
export function startPublicBotsSweep() {
  const started = new Date()
  const note = () => {
    if (publicBotsEnabled()) return
    publicBotsOffSince(started).catch((error: unknown) => {
      logError('mexerica.public_bots.off_note_failed', error)
      setTimeout(note, NOTE_RETRY_MS).unref()
    })
  }
  let running = false
  const sweep = async () => {
    if (running) return
    running = true
    try {
      const dropped = await sweepPublicBots(started)

      if (dropped) logEvent('info', 'mexerica.public_bots.guests_dropped', { dropped })
    } catch (error) {
      logError('mexerica.public_bots.sweep_failed', error)
    } finally {
      running = false
    }
  }

  note()
  const first = setTimeout(() => void sweep(), FIRST_SWEEP_MS)
  const timer = setInterval(() => void sweep(), SWEEP_EVERY_MS)

  first.unref()
  timer.unref()

  return () => {
    clearTimeout(first)
    clearInterval(timer)
  }
}
