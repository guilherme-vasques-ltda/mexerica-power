// When a Bot may start a conversation (MEP-1769). Pure: no clock, no storage. Quiet is the normal
// answer; every rule here only ever holds a Bot back.
import { DAY, digestEveryDays, inQuietHours, localDay } from '@/mexerica/berga/brief-policy'

import { mayNotifyNow } from '../../../../../packages/notice-rule/src/notice-rule.ts'

import type { BriefPreferences } from '@/mexerica/berga/brief-policy'
import type { SilencedUntil } from '../../../../../packages/notice-rule/src/notice-rule.ts'

/** Messages one Bot may start in a person's day. */
export const MAX_PER_BOT = 4
/** Messages a person may get in a day from everything that speaks unasked, all Bots together. */
export const MAX_PER_PERSON = 6
/** Model calls per Bot in a day, spoken or not: a Bot that always stays quiet still stops. */
export const MAX_ASKS_PER_BOT = 4
/** Messages in a row without an answer before it turns itself off. */
export const MAX_IGNORED = 3

export type InitiativeState = {
  enabled: boolean
  quietStart: number
  quietEnd: number
  timeZone: string
  /** The local day the two counts below belong to. */
  day?: string
  asksToday?: number
  spokenToday?: number
  lastSpokenAt?: Date
  /** Messages in a row the person has not answered, the latest included. */
  unanswered?: number
}

export type HoldReason =
  | 'off'
  | 'quiet_hours'
  | 'focus'
  | 'silenced'
  | 'bot_limit'
  | 'person_limit'
  | 'ask_limit'
  | 'waiting_answer'

export type InitiativeVerdict =
  { act: 'look' } | { act: 'hold'; reason: HoldReason } | { act: 'turn_off' }

export type InitiativeInput = {
  state: InitiativeState
  /** The person's own quiet hours and focus, which hold every Bot too. */
  person: Pick<BriefPreferences, 'quietStart' | 'quietEnd' | 'timeZone' | 'focus'>
  silencedUntil: SilencedUntil
  /** Messages the person already got today from everything that speaks unasked. */
  personToday: number
  now: Date
}

const hold = (reason: HoldReason): InitiativeVerdict => ({ act: 'hold', reason })

/** The counts of the person's current day; another day starts from zero. */
export function countsOn(state: InitiativeState, day: string) {
  return state.day === day
    ? { asks: state.asksToday ?? 0, spoken: state.spokenToday ?? 0 }
    : { asks: 0, spoken: 0 }
}

function interruptionHold({ state, person, silencedUntil, now }: InitiativeInput) {
  if (person.focus) return hold('focus')
  if (inQuietHours(state, now) || inQuietHours(person, now)) return hold('quiet_hours')
  if (!mayNotifyNow({ kind: 'other', silencedUntil, now })) return hold('silenced')

  return undefined
}

/** Whether a Bot may look for something to say now, must wait, or has been ignored enough. */
export function mayStart(input: InitiativeInput): InitiativeVerdict {
  const { state, personToday, now } = input

  if (!state.enabled) return hold('off')
  const unanswered = state.unanswered ?? 0
  const waited = state.lastSpokenAt ? now.getTime() - state.lastSpokenAt.getTime() : Infinity

  if (unanswered > 0 && waited < digestEveryDays(unanswered) * DAY) return hold('waiting_answer')
  if (unanswered >= MAX_IGNORED) return { act: 'turn_off' }
  const interrupted = interruptionHold(input)

  if (interrupted) return interrupted
  const { asks, spoken } = countsOn(state, localDay(now, state.timeZone))

  if (spoken >= MAX_PER_BOT) return hold('bot_limit')
  if (personToday >= MAX_PER_PERSON) return hold('person_limit')
  if (asks >= MAX_ASKS_PER_BOT) return hold('ask_limit')

  return { act: 'look' }
}
