// The BERGA private brief: one person's attention cards in one team, built without AI from the
// signals their opted-in sources left and from the Tasks they can see. Every card is checked
// again against its source when shown (Trigger, account, credential, conversation, linked
// resource), so a revoked or removed source drops out instead of lingering.
import { ObjectId } from 'mongodb'

import {
  decisionsDraft,
  digestDraft,
  gitDraft,
  mailDraft,
  meetingDraft,
  sourceDraft,
} from './brief-cards'
import { digestDay, markDigest, notFound } from './brief-digest'
import { inQuietHours, mayInterrupt, parseBriefUpdate } from './brief-policy'
import { defaultDeps } from './brief-reads'
import { briefPreferences, briefSignals, readPreferences, setupBriefIndexes } from './brief-store'

import type { BriefPreferences, BriefSource } from './brief-policy'
import type { BriefScope, BriefSignal } from './brief-store'
import type { BergaBrief, BergaBriefItem, BriefDeps, Draft } from './brief-types'

export type {
  BergaBrief,
  BergaBriefItem,
  BriefDeps,
  BriefSourceState,
  TaskCounts,
} from './brief-types'

export type BriefOptions = { now?: Date; deps?: Partial<BriefDeps> }

type Listed = Draft & { dismissed: boolean }

/** One signal's card, read again from its source; null when the source no longer vouches. */
type Reading = {
  scope: BriefScope
  preferences: BriefPreferences
  revisions: Record<BriefSource, number>
  deps: BriefDeps
  now: Date
}

async function signalDraft(
  signal: BriefSignal,
  { scope, preferences, revisions, deps, now }: Reading,
): Promise<Listed | null> {
  // Consent is checked again: a source turned off shows nothing, even before its cleanup,
  // and a card written before the last revocation of its source never shows again.
  if (!preferences[signal.source] || signal.consentRevision !== revisions[signal.source])
    return null
  let draft: Draft | null

  if (signal.source === 'git') {
    const resource = await deps.gitResource(signal, scope)

    draft = resource && gitDraft(signal, resource)
  } else {
    const check = await deps.trigger(signal, scope)

    if (check && signal.source === 'calendar') {
      const prep =
        signal.kind === 'meeting' && signal.startsAt && deps.meetingPrep
          ? await deps.meetingPrep(scope).catch(() => undefined)
          : undefined

      draft = meetingDraft(signal, check, preferences, now, prep)
    } else {
      draft = check && mailDraft(signal, check)
    }
  }
  if (!draft) return null

  return {
    ...draft,
    ...(signal.sessionId ? { sessionId: signal.sessionId } : {}),
    dismissed: Boolean(signal.dismissedIds?.includes(draft.id)),
  }
}

/** Drops set-aside cards, keeps links the person may open, applies quiet hours, focus and silence. */
async function finalItems(
  drafts: Listed[],
  scope: BriefScope,
  preferences: BriefPreferences,
  deps: BriefDeps,
  now: Date,
): Promise<BergaBriefItem[]> {
  // A card links only a conversation the person still owns in this team.
  const linked = await deps.ownSessions(scope, [
    ...new Set(drafts.flatMap((draft) => (draft.sessionId ? [draft.sessionId] : []))),
  ])
  const interruptible = mayInterrupt(preferences, now, await deps.silencedUntil(scope.userId))

  return drafts
    .filter((draft) => !draft.dismissed)
    .map(({ critical, dismissed: _dismissed, sessionId, ...draft }) => ({
      ...draft,
      ...(sessionId && linked.has(sessionId) ? { sessionId } : {}),
      urgent: critical && interruptible,
      held: critical && !interruptible,
    }))
    .sort(
      (a, b) =>
        Number(b.urgent) - Number(a.urgent) ||
        Number(b.held) - Number(a.held) ||
        b.at.localeCompare(a.at),
    )
}

export async function bergaBrief(
  scope: BriefScope,
  options: BriefOptions = {},
): Promise<BergaBrief> {
  const now = options.now ?? new Date()
  const deps = { ...defaultDeps, ...options.deps }
  const cleanScope = { teamId: scope.teamId, userId: scope.userId }

  await setupBriefIndexes()
  const { doc, preferences, saved, revisions } = await readPreferences(cleanScope)
  const [signals, sources, decisions, tasks, director] = await Promise.all([
    // Past cards are filtered here: the TTL monitor removes them only up to a minute later.
    briefSignals()
      .find({ ...cleanScope, expiresAt: { $gt: now } })
      .sort({ receivedAt: -1 })
      .limit(200)
      .toArray(),
    deps.sources(cleanScope, preferences),
    deps.decisions(cleanScope, now),
    preferences.digest ? deps.tasks(cleanScope, now) : Promise.resolve(null),
    deps.director(cleanScope, now),
  ])
  const summary = (day: string) => (tasks ? digestDraft(day, tasks, now) : null)
  const digest = await digestDay(cleanScope, doc, preferences, Boolean(summary('today')), now)
  const drafts: Listed[] = []
  const reading = { scope: cleanScope, preferences, revisions, deps, now }

  for (const signal of signals) {
    const draft = await signalDraft(signal, reading)

    if (draft) drafts.push(draft)
  }
  const dismissed = new Set(doc?.dismissedIds ?? [])
  const extra = [
    decisionsDraft(decisions),
    ...(['calendar', 'email', 'git'] as const).map((source) =>
      sourceDraft(source, sources[source], now),
    ),
    digest.day ? summary(digest.day) : null,
    director,
  ]

  for (const draft of extra)
    if (draft) drafts.push({ ...draft, dismissed: dismissed.has(draft.id) })
  const items = await finalItems(drafts, cleanScope, preferences, deps, now)

  return {
    items,
    preferences,
    preferencesSaved: saved,
    sources,
    quiet: inQuietHours(preferences, now),
    interrupt: items.some((item) => item.urgent),
    cadence: { everyDays: digest.everyDays, ignored: digest.ignored },
    generatedAt: now.toISOString(),
  }
}

/**
 * Applies one of `{dismissId}`, `{openedId}` or `{preferences}` and returns the brief again.
 * Turning a source off deletes what it left, so no pending alert of it survives.
 */
export async function updateBergaBrief(
  scope: BriefScope,
  input: unknown,
  options: BriefOptions = {},
): Promise<BergaBrief> {
  const update = parseBriefUpdate(input)
  const now = options.now ?? new Date()
  const cleanScope = { teamId: scope.teamId, userId: scope.userId }

  await setupBriefIndexes()
  if ('preferences' in update) {
    const off = (['calendar', 'email', 'git'] as const).filter(
      (source) => update.preferences[source] === false,
    )

    // Revoking bumps the source's revision before its cards go, so an event already past the
    // consent check writes a card no brief will show.
    await briefPreferences().updateOne(
      cleanScope,
      {
        $set: { ...update.preferences, updatedAt: now },
        ...(off.length
          ? { $inc: Object.fromEntries(off.map((source) => [`consentRevision.${source}`, 1])) }
          : {}),
        $setOnInsert: cleanScope,
      },
      { upsert: true },
    )

    if (off.length) await briefSignals().deleteMany({ ...cleanScope, source: { $in: off } })
  } else if ('openedId' in update) {
    // Opening the summary is the engagement that resets its cadence; other cards need nothing.
    if (update.openedId.startsWith('digest.'))
      await markDigest(cleanScope, update.openedId, true, now)
  } else {
    const id = update.dismissId

    if (id.startsWith('s.')) {
      const hex = id.split('.')[1] ?? ''

      if (!/^[a-f\d]{24}$/u.test(hex)) throw notFound()
      // Scoped to the person, so an id from someone else's brief matches nothing.
      const result = await briefSignals().updateOne(
        { _id: new ObjectId(hex), ...cleanScope },
        { $addToSet: { dismissedIds: id } },
      )

      if (!result.matchedCount) throw notFound()
    } else if (id.startsWith('digest.')) {
      await markDigest(cleanScope, id, false, now)
    } else if (['decisions.', 'source.', 'director.'].some((prefix) => id.startsWith(prefix))) {
      await briefPreferences().updateOne(
        cleanScope,
        {
          $push: { dismissedIds: { $each: [id], $slice: -50 } },
          $set: { updatedAt: now },
          $setOnInsert: cleanScope,
        },
        { upsert: true },
      )
    } else {
      throw notFound()
    }
  }

  return bergaBrief(cleanScope, options)
}

/** Creates the brief's indexes; the boot calls it once. */
export async function setupBergaBrief(): Promise<void> {
  await setupBriefIndexes()
}
