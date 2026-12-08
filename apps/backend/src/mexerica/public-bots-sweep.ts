import { logError, logEvent } from '@/lib/observability'

import { publicBotsEnabled } from './public-bots'
import { cutOnce } from './public-bots-cut'
import { nextSweepCycle, offState } from './public-bots-state'

import type { Pass } from './public-bots-cut'

const FIRST_SWEEP_MS = 30_000
const SWEEP_EVERY_MS = 5 * 60_000
const NOTE_RETRY_MS = 2_000
/** A pass over chats that changed meanwhile runs again at once, so a busy chat holds no release. */
const PASS_TRIES = 3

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

/**
 * One change to every chat with guest spans, tried again at once over chats that changed meanwhile.
 * Reopening, a chat a newer cycle wrote means this release is stale: it is undone, so the next pass
 * starts a new one instead of waiting on this one for ever. Returns how many Bots left.
 */
async function cutGuestSpans(pass: Pass): Promise<number> {
  let dropped = 0

  for (let tries = 0; tries < PASS_TRIES; tries++) {
    const done = await cutOnce(pass)

    dropped += done.dropped
    if (!done.changed) return dropped
    if (done.newer && pass.reopenFrom) {
      await offState().updateOne(
        { _id: 'off', cycle: pass.cycle },
        { $unset: { cycle: '', releasedAt: '' } },
      )
      break
    }
  }
  // Back on, public Bots stay shut until every chat is cut.
  throw new Error('Chats changed during the public Bots sweep')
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
