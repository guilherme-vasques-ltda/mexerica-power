// The BERGA private brief: one person's attention cards in one team, built without AI from the
// signals their opted-in sources left and from the Tasks they can see. Every card is checked
// again against its source when shown (Trigger, account, credential, conversation, linked
// resource), so a revoked or removed source drops out instead of lingering.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import {
  withAdditionalHiddenSessions,
  withoutHiddenSessions,
} from '@/lib/identity/token-team-scope'
import { reservedViewFor } from '@/mexerica/reserved-bots/boundary'
import { accountLanguage } from '@/mexerica/push-copy'

import { clearFollowUps } from '../mail/clear-follow-ups'

import { decisionsDraft, digestDraft, sourceDraft } from './brief-cards'
import { summaryContent } from './brief-content'
import { briefWords } from './brief-copy'
import { dailySummary, digestDay, forgetDigestContent, markDigest, notFound } from './brief-digest'
import { finalItems } from './brief-final-items'
import { answerCard, deliverLater, liveRules, placeCards, undoRule } from './brief-learning-store'
import { inQuietHours, parseBriefUpdate } from './brief-policy'
import { defaultDeps } from './brief-reads'
import { confirmNoticeReply, replyToNotice } from './brief-reply'
import { signalDraft } from './brief-signal-card'
import { briefPreferences, briefSignals, readPreferences, setupBriefIndexes } from './brief-store'

import type { BriefClock } from './brief-copy'
import type { BriefPreferences, BriefSource, SummaryPace } from './brief-policy'
import type { BriefScope, BriefSignal } from './brief-store'
import type { BergaBrief, BriefDeps, Draft, Listed } from './brief-types'
import type { SupportedLanguage } from '@/mexerica/error-copy'

export { briefView } from './brief-copy'

export type BriefOptions = {
  forAgent?: true
  now?: Date
  deps?: Partial<BriefDeps>
  /** The app's language; without it, the one saved in the account. */
  language?: SupportedLanguage | null
  clock?: BriefClock
}

const wordsFor = async (userId: string, { language, clock }: BriefOptions) =>
  briefWords(language ?? (await accountLanguage(userId)), clock)

export async function bergaBrief(
  scope: BriefScope,
  options: BriefOptions = {},
): Promise<BergaBrief> {
  if (options.forAgent) {
    const { roots, hide } = await reservedViewFor(scope.teamId, '')

    return withAdditionalHiddenSessions([...roots, ...hide], () => readBrief(scope, options))
  }

  return readBrief(scope, options)
}

async function readBrief(scope: BriefScope, options: BriefOptions): Promise<BergaBrief> {
  const now = options.now ?? new Date()
  const deps = { ...defaultDeps, ...options.deps }
  const cleanScope = { teamId: scope.teamId, userId: scope.userId }

  await setupBriefIndexes()
  const { doc, preferences, saved, revisions } = await readPreferences(cleanScope)
  const words = await wordsFor(scope.userId, options)
  const [signals, sources, decisions, tasks, director] = await Promise.all([
    // Past cards are filtered here: the TTL monitor removes them only up to a minute later.
    briefSignals()
      .find({ ...cleanScope, ...withoutHiddenSessions(), expiresAt: { $gt: now } })
      .sort({ receivedAt: -1 })
      .limit(200)
      .toArray(),
    deps.sources(cleanScope, preferences),
    deps.decisions(cleanScope, now),
    preferences.digest ? deps.tasks(cleanScope, now) : Promise.resolve(null),
    deps.director(cleanScope, now, words),
  ])
  const drafts: Listed[] = []
  const reading = { scope: cleanScope, preferences, revisions, deps, now, words }

  for (const signal of signals) {
    const draft = await signalDraft(signal, reading)

    if (draft) drafts.push(draft)
  }
  const rules = await liveRules(cleanScope, doc?.learning?.rules ?? [], deps)
  const placed = placeCards(drafts, rules, dailySummary(doc, preferences, now))
  const summary = (day: string, pace?: SummaryPace) =>
    tasks ? digestDraft(day, tasks, now, words, placed.later, pace) : null
  const digest = await digestDay(
    cleanScope,
    doc,
    preferences,
    Boolean(summary('today')),
    now,
    !options.forAgent,
    summaryContent(tasks, placed.later),
  )
  const dismissed = new Set(doc?.dismissedIds ?? [])
  const extra = [
    decisionsDraft(decisions, words),
    ...(['calendar', 'email', 'git'] as const).map((source) =>
      sourceDraft(source, sources[source], now, words),
    ),
    digest.day ? summary(digest.day, digest.pace) : null,
    director,
  ]

  for (const draft of extra)
    if (draft && !dismissed.has(draft.id)) placed.shown.push({ ...draft, dismissed: false })
  const [items, later] = await Promise.all([
    finalItems(placed.shown, cleanScope, preferences, deps, now),
    finalItems(placed.later, cleanScope, preferences, deps, now),
  ])

  return {
    items,
    later,
    learned: placed.learned,
    preferences,
    preferencesSaved: saved,
    sources,
    quiet: inQuietHours(preferences, now),
    interrupt: items.some((item) => item.urgent),
    cadence: { everyDays: digest.pace.everyDays, ignored: digest.ignored },
    generatedAt: now.toISOString(),
  }
}

/**
 * Applies one of `{dismissId}`, `{openedId}`, `{preferences}`, `{answer}` or `{undoRule}` and
 * returns the brief again.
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
        $set: {
          ...update.preferences,
          // The choice starts the count again, so leaving it never jumps to a summary a week.
          ...(update.preferences.keepDaily === undefined ? {} : { 'digestState.ignored': 0 }),
          updatedAt: now,
        },
        ...(off.length
          ? { $inc: Object.fromEntries(off.map((source) => [`consentRevision.${source}`, 1])) }
          : {}),
        $setOnInsert: cleanScope,
      },
      { upsert: true },
    )

    if (off.includes('email')) await clearFollowUps(cleanScope)
    if (off.length) await briefSignals().deleteMany({ ...cleanScope, source: { $in: off } })
  } else if ('answer' in update) {
    const card = await cardOf(cleanScope, update.answer.id, options)
    const deps = { ...defaultDeps, ...options.deps }
    const ruleCreated = await answerCard(cleanScope, update.answer, card, deps, now)
    const brief = await bergaBrief(cleanScope, options)

    return ruleCreated ? { ...brief, ruleCreated } : brief
  } else if ('undoRule' in update) {
    await undoRule(cleanScope, update.undoRule, now)
  } else if ('noticeReply' in update || 'confirmNoticeReply' in update) {
    if (!config.mexericaBergaNoticeReplies) throw notFound()
    const response = 'noticeReply' in update ? update.noticeReply : update.confirmNoticeReply
    const context = {
      scope: cleanScope,
      now,
      readCard: () => cardOf(cleanScope, response.id, options),
      deps: { ...defaultDeps, ...options.deps },
    }

    if ('text' in response) {
      const language = options.language ?? (await accountLanguage(scope.userId))
      const noticeReply = await replyToNotice(context, response, language)

      return { ...(await bergaBrief(cleanScope, options)), noticeReply }
    }
    const ruleCreated = await confirmNoticeReply(context, response)
    const brief = await bergaBrief(cleanScope, options)

    return ruleCreated ? { ...brief, ruleCreated } : brief
  } else if ('openedId' in update) {
    // Opening the summary is the engagement that resets its cadence; other cards need nothing.
    if (update.openedId.startsWith('digest.'))
      await actOnDigest(cleanScope, update.openedId, true, update.told, options)
  } else {
    await dismiss(cleanScope, update.dismissId, update.told, options)
  }

  return bergaBrief(cleanScope, options)
}

function signalId(id: string): ObjectId {
  const hex = /^s\.([a-f\d]{24})\./u.exec(id)?.[1]

  if (!hex) throw notFound()

  return new ObjectId(hex)
}

/** The signal's card as it reads now. Scoped, so an id from someone else's brief matches nothing. */
async function cardOf(scope: BriefScope, id: string, options: BriefOptions) {
  const now = options.now ?? new Date()
  const signal = await briefSignals().findOne({
    _id: signalId(id),
    ...scope,
    expiresAt: { $gt: now },
  })

  if (!signal) return undefined
  const { preferences, revisions } = await readPreferences(scope)
  const deps = { ...defaultDeps, ...options.deps }

  const words = await wordsFor(scope.userId, options)
  const reading = { scope, preferences, revisions, deps, now, words }

  return (await signalDraft(signal, reading)) ?? undefined
}

/**
 * The summary told about the cards kept for it: acting on it settles them too, except one that
 * arrived after the summary on screen. An app that does not say which it told settles them all.
 */
async function actOnDigest(
  scope: BriefScope,
  id: string,
  opened: boolean,
  told: string[] | undefined,
  options: BriefOptions,
) {
  if (!(await markDigest(scope, id, opened, options.now ?? new Date()))) return
  const { later } = await bergaBrief(scope, options)
  const delivered = later.map((item) => item.id).filter((kept) => !told || told.includes(kept))

  if (delivered.length < later.length) await forgetDigestContent(scope, id)
  await deliverLater(scope, delivered)
}

async function dismiss(
  scope: BriefScope,
  id: string,
  told: string[] | undefined,
  options: BriefOptions,
) {
  if (id.startsWith('s.')) {
    // Scoped to the person, so an id from someone else's brief matches nothing.
    const result = await briefSignals().updateOne(
      { _id: signalId(id), ...scope },
      { $addToSet: { dismissedIds: id } },
    )

    if (!result.matchedCount) throw notFound()
  } else if (id.startsWith('digest.')) {
    await actOnDigest(scope, id, false, told, options)
  } else if (['decisions.', 'source.', 'director.'].some((prefix) => id.startsWith(prefix))) {
    await briefPreferences().updateOne(
      scope,
      {
        $push: { dismissedIds: { $each: [id], $slice: -50 } },
        $set: { updatedAt: options.now ?? new Date() },
        $setOnInsert: scope,
      },
      { upsert: true },
    )
  } else {
    throw notFound()
  }
}
