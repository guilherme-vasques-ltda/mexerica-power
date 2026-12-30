// What a person's answers to the brief's cards teach it (MEP-322): counting, never AI. Two equal
// answers in a row, about two different cards of the same subject, become a rule the person can
// always see and undo. Pure: every rule is tested with a fixed clock.
import { AppError } from '@/lib/errors'

import { BRIEF_ANSWERS, DAY } from './brief-policy'

import type { Draft } from './brief-types'

export type BriefAnswer = (typeof BRIEF_ANSWERS)[number]

/** One answer waiting for an equal one. `subject` is the card, so answering it twice counts once. */
export type BriefClue = { key: string; answer: BriefAnswer; subject: string; at: Date }

export type BriefRule = {
  /** What it covers: `mail:<trigger>:<filter>`, `meeting:<trigger>:<filter>` or `git_recovered`. */
  key: string
  answer: BriefAnswer
  /** The answer this rule replaced, which undoing brings back. */
  replaced?: BriefAnswer
  /** Explicitly confirmed in a written reply; only filters optional notices. */
  confirmed?: true
  replacedConfirmed?: true
  at: Date
}

/** Short-lived confirmation. The reply itself is never stored. */
export type BriefReplyProof = {
  token: string
  cardId: string
  key: string
  binding: string
  expiresAt: Date
}

/** Stored with the brief preferences. `revision` guards two devices answering at once. */
export type BriefLearning = {
  revision: number
  clues: BriefClue[]
  rules: BriefRule[]
  replyProofs?: BriefReplyProof[]
}

export const EMPTY_LEARNING: BriefLearning = { revision: 0, clues: [], rules: [] }
export const MAX_RULES = 20
const CLUE_DAYS = 14
const MAX_CLUES = 50

/**
 * The answers a card takes. Decisions, a changed meeting, a blocked pull request, a source with a
 * problem and the Director's card take none: they are never silenced. A meeting cannot wait for
 * the summary, which could come after it.
 */
export function answersFor(kind: Draft['kind']): readonly BriefAnswer[] {
  if (kind === 'mail' || kind === 'git_recovered') return BRIEF_ANSWERS

  return kind === 'meeting' ? ['earlier', 'never'] : []
}

/** Adds one answer; `created` when it completed a rule. */
export function learn(
  learning: BriefLearning,
  { key, answer, subject }: Omit<BriefClue, 'at'>,
  now: Date,
): BriefLearning & { created?: string } {
  const oldest = now.getTime() - CLUE_DAYS * DAY
  const clues = learning.clues.filter((clue) => clue.at.getTime() > oldest)
  const previous = clues.find((clue) => clue.key === key)
  const others = clues.filter((clue) => clue.key !== key)
  const rule = learning.rules.find((entry) => entry.key === key)
  const next = { ...learning, revision: learning.revision + 1 }

  // The rule already says so: nothing to learn, and an opposite answer before it no longer counts.
  if (rule?.answer === answer) return { ...next, clues: others }
  if (previous?.answer !== answer || previous.subject === subject) {
    return {
      ...next,
      clues: [...others, { key, answer, subject, at: now }].slice(-MAX_CLUES),
    }
  }

  return saveRule({ ...next, clues: others }, { key, answer, at: now }, rule)
}

export function confirmDecline(
  learning: BriefLearning,
  key: string,
  now: Date,
): BriefLearning & { created?: string } {
  const rule = learning.rules.find((entry) => entry.key === key)
  const next = {
    ...learning,
    revision: learning.revision + 1,
    clues: learning.clues.filter((clue) => clue.key !== key),
  }

  return rule?.answer === 'never'
    ? next
    : saveRule(next, { key, answer: 'never', confirmed: true, at: now }, rule)
}

function saveRule(
  learning: BriefLearning,
  rule: BriefRule,
  previous: BriefRule | undefined,
): BriefLearning & { created: string } {
  if (!previous && learning.rules.length >= MAX_RULES)
    throw new AppError(409, 'berga_rules_full', 'Undo a learned rule before adding another')

  return {
    ...learning,
    rules: [
      ...learning.rules.filter((entry) => entry.key !== rule.key),
      {
        ...rule,
        ...(previous ? { replaced: previous.answer } : {}),
        ...(previous?.confirmed ? { replacedConfirmed: true } : {}),
      },
    ],
    created: rule.key,
  }
}

/** Back to what applied before the rule: the one it replaced, or none. */
export function unlearn(learning: BriefLearning, key: string, now: Date): BriefLearning | null {
  const rule = learning.rules.find((entry) => entry.key === key)

  if (!rule) return null

  return {
    ...learning,
    revision: learning.revision + 1,
    clues: learning.clues.filter((clue) => clue.key !== key),
    rules: learning.rules.flatMap((entry) => {
      if (entry !== rule) return [entry]

      return rule.replaced
        ? [
            {
              key,
              answer: rule.replaced,
              at: now,
              ...(rule.replacedConfirmed ? { confirmed: true as const } : {}),
            },
          ]
        : []
    }),
  }
}
