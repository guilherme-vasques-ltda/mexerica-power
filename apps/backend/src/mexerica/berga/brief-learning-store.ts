// Saves what the brief learned from its owner's answers and tells which rules still apply.
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'

import { notFound } from './brief-digest'
import { EMPTY_LEARNING, answersFor, learn, unlearn } from './brief-learning'
import { briefPreferences, briefSignals } from './brief-store'

import type { BriefAnswer, BriefLearning, BriefRule } from './brief-learning'
import type { BriefScope } from './brief-store'
import type { BriefDeps, LearnedRule, Listed, Placed } from './brief-types'

/** `mail:<trigger>:<filter>` → its Trigger. */
const triggerOf = (key: string) => key.split(':')[1]

/**
 * The rules still in force, with the Trigger's current name. A rule of a deleted Trigger, or of one
 * whose filter changed, is left out: what it silenced is no longer what would arrive.
 */
export async function liveRules(
  scope: BriefScope,
  rules: readonly BriefRule[],
  deps: Pick<BriefDeps, 'ruleTriggers'>,
): Promise<(BriefRule & { name?: string })[]> {
  const ids = [...new Set(rules.flatMap((rule) => triggerOf(rule.key) ?? []))]
  const triggers = ids.length ? await deps.ruleTriggers(scope, ids) : new Map<string, never>()

  return rules.flatMap((rule) => {
    const id = triggerOf(rule.key)

    if (!id) return [rule]
    const trigger = triggers.get(id)

    return trigger && rule.key.endsWith(`:${trigger.filter}`)
      ? [{ ...rule, name: trigger.name }]
      : []
  })
}

/** Splits the cards by what the person answered: shown, kept for the summary, or silenced. */
export function placeCards(
  drafts: readonly Listed[],
  rules: readonly (BriefRule & { name?: string })[],
  summaryDaily: boolean,
): Placed {
  const shown: Listed[] = []
  const later: Listed[] = []
  const silenced = new Map<string, number>()

  for (const draft of drafts) {
    if (draft.dismissed) continue
    const rule = rules.find((entry) => entry.key === draft.ruleKey)
    // An answer to this very card comes before the rule.
    const answer =
      rule?.confirmed && !draft.critical
        ? rule.answer
        : (draft.answered ?? (rule?.confirmed ? undefined : rule?.answer))

    if (answer === 'never')
      silenced.set(draft.ruleKey ?? '', (silenced.get(draft.ruleKey ?? '') ?? 0) + 1)
    // Without a summary every day the card could expire unseen, so it shows when it happens.
    else if (answer === 'later' && summaryDaily) later.push(draft)
    else shown.push(draft)
  }
  const learned: LearnedRule[] = rules.map(({ key, answer, at, name, confirmed }) => ({
    id: key,
    kind: key.startsWith('mail:')
      ? 'mail'
      : key.startsWith('meeting:')
        ? 'meeting'
        : 'git_recovered',
    ...(name ? { name } : {}),
    answer,
    ...(confirmed ? { confirmed } : {}),
    silenced: silenced.get(key) ?? 0,
    at: at.toISOString(),
  }))

  return { shown, later, learned }
}

/** Reads, changes and saves the learning; retried when another device saved first. */
export async function changeLearning<T extends BriefLearning>(
  scope: BriefScope,
  now: Date,
  apply: (learning: BriefLearning) => Promise<T> | T,
): Promise<T> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const doc = await briefPreferences().findOne(scope)

    if (!doc) throw notFound()
    const next = await apply(doc.learning ?? EMPTY_LEARNING)
    const { revision, clues, rules, replyProofs } = next
    const { matchedCount } = await briefPreferences().updateOne(
      {
        ...scope,
        'learning.revision': doc.learning?.revision ?? { $exists: false },
        consentRevision: doc.consentRevision ?? { $exists: false },
      },
      {
        $set: {
          learning: { revision, clues, rules, ...(replyProofs?.length ? { replyProofs } : {}) },
          updatedAt: now,
        },
      },
    )

    if (matchedCount) return next
  }
  throw new AppError(409, 'berga_brief_busy', 'The brief changed meanwhile; try again')
}

/** Applies the answer to its card at once and counts it; returns the rule it completed, if any. */
export async function answerCard(
  scope: BriefScope,
  { id, answer }: { id: string; answer: BriefAnswer },
  card: Listed | undefined,
  deps: Pick<BriefDeps, 'ruleTriggers'>,
  now: Date,
): Promise<string | undefined> {
  const key = card?.ruleKey

  if (!card || !key) throw notFound()
  if (!answersFor(card.kind).includes(answer))
    throw new AppError(400, 'invalid_berga_brief', 'This notice does not take that answer')
  const { created } = await changeLearning(scope, now, async (learning) =>
    learn(
      { ...learning, rules: await stillLive(scope, learning.rules, deps) },
      { key, answer, subject: card.subject ?? card.id },
      now,
    ),
  )

  await briefSignals().updateOne(
    { _id: new ObjectId(id.split('.')[1]), ...scope },
    answer === 'never'
      ? { $addToSet: { dismissedIds: id } }
      : { $set: { answered: { id, answer } } },
  )

  return created
}

export async function stillLive(
  scope: BriefScope,
  rules: BriefRule[],
  deps: Pick<BriefDeps, 'ruleTriggers'>,
): Promise<BriefRule[]> {
  const live = new Set((await liveRules(scope, rules, deps)).map((rule) => rule.key))

  return rules.filter((rule) => live.has(rule.key))
}

export async function undoRule(scope: BriefScope, key: string, now: Date): Promise<void> {
  await changeLearning(scope, now, (learning) => {
    const next = unlearn(learning, key, now)

    if (!next) throw notFound()

    return next
  })
}

/** The summary told about these cards and the person acted on it, so they are done. */
export async function deliverLater(scope: BriefScope, ids: readonly string[]): Promise<void> {
  if (!ids.length) return
  await briefSignals().bulkWrite(
    ids.map((id) => ({
      updateOne: {
        filter: { _id: new ObjectId(id.split('.')[1]), ...scope },
        update: { $addToSet: { dismissedIds: id } },
      },
    })),
  )
}
