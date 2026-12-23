import { describe, expect, test } from 'bun:test'

import { MAX_ASKS_PER_BOT, MAX_PER_BOT, MAX_PER_PERSON, mayStart } from './policy'

import type { InitiativeInput, InitiativeState } from './policy'

const HOUR = 3_600_000
const zone = 'America/Sao_Paulo'
// 15:00 in São Paulo.
const now = new Date('2026-12-23T18:00:00Z')
const today = '2026-12-23'
const ago = (hours: number) => new Date(now.getTime() - hours * HOUR)
const run = (state: Partial<InitiativeState> = {}, rest: Partial<InitiativeInput> = {}) =>
  mayStart({
    state: { enabled: true, quietStart: 22 * 60, quietEnd: 8 * 60, timeZone: zone, ...state },
    person: { quietStart: 22 * 60, quietEnd: 8 * 60, timeZone: zone, focus: false },
    silencedUntil: null,
    personToday: 0,
    now,
    ...rest,
  })
const held = (reason: string) => ({ act: 'hold', reason }) as never

describe('when a Bot may start a conversation', () => {
  test('only when it was turned on', () => {
    expect(run()).toEqual({ act: 'look' })
    expect(run({ enabled: false })).toEqual(held('off'))
  })

  test('never in its quiet hours, the person’s, their focus or their silence', () => {
    const night = new Date('2026-12-24T02:00:00Z')
    const person = { quietStart: 14 * 60, quietEnd: 16 * 60, timeZone: zone, focus: false }

    expect(run({}, { now: night })).toEqual(held('quiet_hours'))
    expect(run({}, { person })).toEqual(held('quiet_hours'))
    expect(run({}, { person: { ...person, focus: true } })).toEqual(held('focus'))
    expect(run({}, { silencedUntil: 'manual' })).toEqual(held('silenced'))
  })

  test('each limit holds it on its own', () => {
    expect(run({ day: today, spokenToday: MAX_PER_BOT - 1 })).toEqual({ act: 'look' })
    expect(run({ day: today, spokenToday: MAX_PER_BOT })).toEqual(held('bot_limit'))
    expect(run({}, { personToday: MAX_PER_PERSON - 1 })).toEqual({ act: 'look' })
    expect(run({}, { personToday: MAX_PER_PERSON })).toEqual(held('person_limit'))
  })

  test('a Bot that always stays quiet still runs out of model calls', () => {
    expect(run({ day: today, spokenToday: 0, asksToday: MAX_ASKS_PER_BOT })).toEqual(
      held('ask_limit'),
    )
  })

  test('the counts start again at the person’s midnight, not at UTC’s', () => {
    const state = { day: today, spokenToday: MAX_PER_BOT, quietStart: 0, quietEnd: 0 }
    const person = { quietStart: 0, quietEnd: 0, timeZone: zone, focus: false }

    expect(run(state, { person, now: new Date('2026-12-24T02:59:00Z') })).toEqual(held('bot_limit'))
    expect(run(state, { person, now: new Date('2026-12-24T03:00:00Z') })).toEqual({ act: 'look' })
  })

  test('without an answer it waits 1, then 2 days, and after the third and 4 more turns off', () => {
    const after = (unanswered: number, hours: number) =>
      run({ unanswered, lastSpokenAt: ago(hours) })

    expect(after(1, 23)).toEqual(held('waiting_answer'))
    expect(after(1, 24)).toEqual({ act: 'look' })
    expect(after(2, 47)).toEqual(held('waiting_answer'))
    expect(after(2, 48)).toEqual({ act: 'look' })
    expect(after(3, 95)).toEqual(held('waiting_answer'))
    expect(after(3, 96)).toEqual({ act: 'turn_off' })
  })

  test('an answer lifts the wait at once', () => {
    expect(run({ unanswered: 0, lastSpokenAt: ago(1) })).toEqual({ act: 'look' })
  })
})
