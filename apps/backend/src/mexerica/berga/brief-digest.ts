// The daily summary's cadence: shown when due in the person's day, stretched by each one
// ignored in a row, reset by opening one. Guarded so two devices count one summary.
import { AppError } from '@/lib/errors'

import { daysBetween, inQuietHours, localDay, summaryPace } from './brief-policy'
import { briefPreferences, isDuplicateKey } from './brief-store'

import type { BriefPreferences, SummaryPace } from './brief-policy'
import type { BriefPreferencesDoc, BriefScope } from './brief-store'

export const notFound = () => new AppError(404, 'not_found', 'Brief item not found')

/** Whether today's summary comes every day, or stretched by the ones ignored. */
export function dailySummary(
  doc: BriefPreferencesDoc | null,
  preferences: BriefPreferences,
  now: Date,
): boolean {
  const state = doc?.digestState ?? { ignored: 0 }
  const missed =
    state.lastShown &&
    state.lastShown !== localDay(now, preferences.timeZone) &&
    state.lastActed !== state.lastShown

  const { everyDays } = summaryPace(state.ignored + (missed ? 1 : 0), preferences.keepDaily)

  return preferences.digest && everyDays === 1
}

/** Shows today's summary when its cadence is due, counting the last one ignored if it was. */
export async function digestDay(
  scope: BriefScope,
  doc: BriefPreferencesDoc | null,
  preferences: BriefPreferences,
  hasNews: boolean,
  now: Date,
  record = true,
  content?: string,
): Promise<{ day?: string; pace: SummaryPace; ignored: number }> {
  const state = doc?.digestState ?? { ignored: 0 }
  const today = localDay(now, preferences.timeZone)

  // A cleared queue can return later with the same work. A visible card can
  // also change during the day. Neither event advances the daily cadence.
  const visible = state.lastShown === today && state.lastActed !== today

  if (
    record &&
    preferences.digest &&
    content &&
    state.lastContent &&
    content !== state.lastContent &&
    (!hasNews || visible)
  ) {
    await briefPreferences().updateOne(
      {
        ...scope,
        'digestState.lastShown': state.lastShown,
        'digestState.lastContent': state.lastContent,
      },
      { $set: { 'digestState.lastContent': content, updatedAt: now } },
    )
  }

  if (state.lastShown === today) {
    return {
      ...(state.lastActed === today ? {} : { day: today }),
      pace: summaryPace(state.ignored, preferences.keepDaily),
      ignored: state.ignored,
    }
  }
  // The last summary, never acted on, already counts as ignored when the next one is weighed.
  const ignored =
    state.lastShown && state.lastActed !== state.lastShown ? state.ignored + 1 : state.ignored
  const pace = summaryPace(ignored, preferences.keepDaily)
  const due = !state.lastShown || daysBetween(state.lastShown, today) >= pace.everyDays

  // An empty summary is not shown, so it cannot be ignored either.
  if (!preferences.digest || !hasNews || !due || inQuietHours(preferences, now))
    return { pace, ignored }
  // An unchanged day is not another ignored summary. Decisions and urgent cards
  // are independent of the digest. Keep daily always wins.
  if (!preferences.keepDaily && content && state.lastContent === content) return { pace, ignored }
  if (!record) return { day: today, pace, ignored }
  // Guarded by the day last shown, so two devices opening at once count one summary.
  const shown = await briefPreferences()
    .updateOne(
      { ...scope, 'digestState.lastShown': state.lastShown ?? { $exists: false } },
      {
        $set: {
          digestState: { ...state, lastShown: today, ignored, lastContent: content },
          updatedAt: now,
        },
      },
      { upsert: !doc },
    )
    .then(
      (result) => Boolean(result.matchedCount || result.upsertedCount),
      (error: unknown) => {
        if (isDuplicateKey(error)) return false
        throw error
      },
    )

  return shown
    ? { day: today, pace, ignored }
    : digestDay(
        scope,
        await briefPreferences().findOne(scope),
        preferences,
        hasNews,
        now,
        record,
        content,
      )
}

export async function forgetDigestContent(scope: BriefScope, id: string) {
  const day = id.slice('digest.'.length)

  await briefPreferences().updateOne(
    { ...scope, 'digestState.lastShown': day, 'digestState.lastActed': day },
    { $unset: { 'digestState.lastContent': '' } },
  )
}

/**
 * Acting on today's summary: opening it resets the cadence, setting it aside counts as ignored.
 * False when it was already acted on.
 */
export async function markDigest(
  scope: BriefScope,
  id: string,
  opened: boolean,
  now: Date,
): Promise<boolean> {
  const day = id.slice('digest.'.length)
  const result = await briefPreferences().updateOne(
    { ...scope, 'digestState.lastShown': day, 'digestState.lastActed': { $ne: day } },
    opened
      ? { $set: { 'digestState.lastActed': day, 'digestState.ignored': 0, updatedAt: now } }
      : {
          $set: { 'digestState.lastActed': day, updatedAt: now },
          $inc: { 'digestState.ignored': 1 },
        },
  )

  // Acting twice on the same summary counts once.
  if (
    !result.matchedCount &&
    !(await briefPreferences().findOne({ ...scope, 'digestState.lastShown': day }))
  )
    throw notFound()

  return Boolean(result.matchedCount)
}
