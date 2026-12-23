import { describe, expect, test } from 'bun:test'

import { EMPTY_LEARNING, MAX_RULES, answersFor, learn, unlearn } from './brief-learning'
import { DAY, parseBriefUpdate } from './brief-policy'

import type { BriefLearning } from './brief-learning'
import type { BriefAnswer } from './brief-learning'

const t0 = new Date('2026-12-11T17:00:00Z')
const days = (count: number) => new Date(t0.getTime() + count * DAY)
const key = 'mail:t1:f1'
const say = (learning: BriefLearning, answer: BriefAnswer, subject: string, at = t0, about = key) =>
  learn(learning, { key: about, answer, subject }, at)
const rulesOf = (learning: BriefLearning) => learning.rules.map((rule) => [rule.key, rule.answer])

describe('what the brief learns', () => {
  test('one answer never makes a rule; two equal ones do', () => {
    const once = say(EMPTY_LEARNING, 'never', 'a')

    expect(once.rules).toEqual([])
    expect(once.created).toBeUndefined()
    const twice = say(once, 'never', 'b')

    expect(rulesOf(twice)).toEqual([[key, 'never']])
    expect(twice.created).toBe(key)
    expect(twice.clues).toEqual([])
  })

  test('alternating answers, the same card twice and another subject make none', () => {
    const alternated = say(say(say(EMPTY_LEARNING, 'never', 'a'), 'later', 'b'), 'never', 'c')

    expect(alternated.rules).toEqual([])
    expect(say(say(EMPTY_LEARNING, 'never', 'a'), 'never', 'a').rules).toEqual([])
    expect(say(say(EMPTY_LEARNING, 'never', 'a'), 'never', 'b', t0, 'mail:t2:f1').rules).toEqual([])
  })

  test('a clue expires after 14 days', () => {
    const once = say(EMPTY_LEARNING, 'never', 'a')

    expect(say(once, 'never', 'b', days(14)).rules).toEqual([])
    expect(say(once, 'never', 'b', days(13.9)).rules).toHaveLength(1)
  })

  test('two opposite answers replace the rule, and undoing brings the old one back', () => {
    const never = say(say(EMPTY_LEARNING, 'never', 'a'), 'never', 'b')
    const later = say(say(never, 'later', 'c'), 'later', 'd')

    expect(rulesOf(later)).toEqual([[key, 'later']])
    const back = unlearn(later, key, t0)

    expect(back && rulesOf(back)).toEqual([[key, 'never']])
    expect(back && unlearn(back, key, t0)?.rules).toEqual([])
    expect(unlearn(EMPTY_LEARNING, key, t0)).toBeNull()
  })

  test('an answer that agrees with the rule clears an opposite one before it', () => {
    const never = say(say(EMPTY_LEARNING, 'never', 'a'), 'never', 'b')
    const agreed = say(say(never, 'later', 'c'), 'never', 'd')

    expect(rulesOf(say(agreed, 'later', 'e'))).toEqual([[key, 'never']])
  })

  test('the rule after the limit is refused, but an existing one can still change', () => {
    const full: BriefLearning = {
      revision: 1,
      clues: [],
      rules: Array.from({ length: MAX_RULES }, (_, index) => ({
        key: `mail:t${String(index)}:f1`,
        answer: 'never' as const,
        at: t0,
      })),
    }

    expect(() => say(say(full, 'never', 'a', t0, 'new'), 'never', 'b', t0, 'new')).toThrow('Undo')
    expect(say(say(full, 'later', 'a'), 'later', 'b').rules).toHaveLength(MAX_RULES)
  })

  test('problems, decisions and a changed meeting take no answer', () => {
    for (const kind of [
      'decisions',
      'meeting_changed',
      'git_blocked',
      'source_limit',
      'director',
      'digest',
    ] as const)
      expect(answersFor(kind)).toEqual([])
    expect(answersFor('meeting')).not.toContain('later')
  })

  test('an update carries exactly one change', () => {
    const answer = { id: 's.1.n1', answer: 'never' }

    expect(parseBriefUpdate({ answer })).toEqual({ answer: { id: 's.1.n1', answer: 'never' } })
    expect(() => parseBriefUpdate({ answer, dismissId: 's.1.n1' })).toThrow()
    expect(() => parseBriefUpdate({ answer: { ...answer, key } })).toThrow()
    expect(() => parseBriefUpdate({ answer: { ...answer, answer: 'maybe' } })).toThrow()
  })
})
