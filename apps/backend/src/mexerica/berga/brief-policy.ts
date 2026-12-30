// Pure rules of the BERGA brief: the person's clock, quiet hours, meeting phases, digest cadence
// and the strict body of an update. No I/O, so every rule is tested with a fixed clock.
import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { mayNotifyNow } from '../../../../../packages/notice-rule/src/notice-rule.ts'

import type { SilencedUntil } from '../../../../../packages/notice-rule/src/notice-rule.ts'

export type BriefSource = 'calendar' | 'email' | 'git'

export type BriefPreferences = {
  calendar: boolean
  email: boolean
  git: boolean
  /** Minutes after local midnight, 0–1439. Equal to quietEnd: no quiet window. */
  quietStart: number
  quietEnd: number
  timeZone: string
  focus: boolean
  /** Whether the daily summary of visible Tasks appears. */
  digest: boolean
  /** The person's choice of a summary every day, even with the last ones ignored. */
  keepDaily: boolean
}

/** Every source starts off: receiving an event is no consent to read it. */
export const DEFAULT_PREFERENCES: BriefPreferences = {
  calendar: false,
  email: false,
  git: false,
  quietStart: 22 * 60,
  quietEnd: 8 * 60,
  timeZone: 'America/Sao_Paulo',
  focus: false,
  digest: true,
  keepDaily: false,
}

export const MINUTE = 60_000
export const DAY = 24 * 60 * MINUTE
/** From this many minutes before the start, a meeting alert may interrupt. */
export const IMMINENT_MINUTES = 4

export function validTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value })

    return true
  } catch {
    return false
  }
}

/** Minutes after midnight in `timeZone`. */
export function localMinutes(now: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0)

  return read('hour') * 60 + read('minute')
}

/** The local calendar day, `YYYY-MM-DD`. */
export function localDay(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

export function localTime(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(at)
}

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY)

export function inQuietHours(
  prefs: Pick<BriefPreferences, 'quietStart' | 'quietEnd' | 'timeZone'>,
  now: Date,
): boolean {
  const { quietStart: start, quietEnd: end } = prefs

  if (start === end) return false
  const minutes = localMinutes(now, prefs.timeZone)

  return start < end ? minutes >= start && minutes < end : minutes >= start || minutes < end
}

/**
 * Nothing interrupts during quiet hours, focus or a silence of the person's notices: no urgent
 * exception is configurable yet.
 */
export const mayInterrupt = (
  prefs: BriefPreferences,
  now: Date,
  silencedUntil: SilencedUntil = null,
) =>
  !prefs.focus && !inQuietHours(prefs, now) && mayNotifyNow({ kind: 'other', silencedUntil, now })

/** Days between summaries: each ignored one in a row stretches the wait, up to a week. */
const CADENCE_DAYS = [1, 1, 2, 4, 7] as const

export function digestEveryDays(ignored: number): number {
  return CADENCE_DAYS[Math.min(Math.max(ignored, 0), CADENCE_DAYS.length - 1)] ?? 7
}

export type SummaryPace = { everyDays: number; next: number }

/** Days until the next summary now, and if this one is ignored too. */
export const summaryPace = (ignored: number, keepDaily: boolean): SummaryPace =>
  keepDaily
    ? { everyDays: 1, next: 1 }
    : { everyDays: digestEveryDays(ignored), next: digestEveryDays(ignored + 1) }

export type MeetingPhase = 'soon' | 'imminent' | 'started'

export function meetingPhase(startsAt: Date, now: Date): MeetingPhase {
  const left = startsAt.getTime() - now.getTime()

  if (left <= 0) return 'started'

  return left <= IMMINENT_MINUTES * MINUTE ? 'imminent' : 'soon'
}

/** Show it when it happens, keep it for the daily summary, or do not show it. */
export const BRIEF_ANSWERS = ['earlier', 'later', 'never'] as const

export const minuteOfDay = z.number().int().min(0).max(1439)
const preferencesInput = z
  .object({
    calendar: z.boolean(),
    email: z.boolean(),
    git: z.boolean(),
    quietStart: minuteOfDay,
    quietEnd: minuteOfDay,
    timeZone: z.string().min(1).max(64).refine(validTimeZone, 'Unknown time zone'),
    focus: z.boolean(),
    digest: z.boolean(),
    keepDaily: z.boolean(),
  })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Nothing to change')

const itemId = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[\w.:-]+$/u)

/** The kept cards the summary on screen told about, when the change is about that summary. */
const toldIds = z.array(itemId).max(200).optional()

const noticeReply = z
  .object({ id: itemId, revision: z.string().regex(/^[\da-f]{64}$/u), text: z.string().max(160) })
  .strict()
const confirmNoticeReply = z.object({ id: itemId, token: z.uuid(), accept: z.boolean() }).strict()

export const AGENDA_BODY_LIMIT = 5_000
const agendaId = z.string().regex(/^s\.[a-f\d]{24}\.agenda\.-?\d{1,16}\.-?\d{1,16}\.\d{1,16}$/u)
const agendaChange = z.discriminatedUnion('intent', [
  z.object({ id: agendaId, intent: z.literal('prepare') }).strict(),
  z.object({ id: agendaId, intent: z.literal('open') }).strict(),
  z
    .object({
      id: agendaId,
      intent: z.literal('save'),
      revision: z
        .number()
        .int()
        .positive()
        .max(Number.MAX_SAFE_INTEGER - 1),
      body: z.string().max(AGENDA_BODY_LIMIT),
    })
    .strict(),
])

export type BriefAgendaChange = z.infer<typeof agendaChange>

const updateInput = z.union([
  z.object({ dismissId: itemId, told: toldIds }).strict(),
  z.object({ openedId: itemId, told: toldIds }).strict(),
  z.object({ preferences: preferencesInput }).strict(),
  z.object({ answer: z.object({ id: itemId, answer: z.enum(BRIEF_ANSWERS) }).strict() }).strict(),
  z.object({ undoRule: itemId }).strict(),
  z.object({ noticeReply }).strict(),
  z.object({ confirmNoticeReply }).strict(),
  z.object({ meetingAgenda: agendaChange }).strict(),
])

export type BriefUpdate = z.infer<typeof updateInput>

export function parseBriefUpdate(input: unknown): BriefUpdate {
  const parsed = updateInput.safeParse(input)

  if (!parsed.success) {
    throw new AppError(
      400,
      'invalid_berga_brief',
      'Send exactly one brief update with known fields',
    )
  }

  return parsed.data
}

export type MailCategory = 'invoice' | 'renewal'

const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/**
 * The category a Gmail Trigger's own query guarantees: only an explicit, positive
 * `subject:fatura` or `subject:renovação` term in a query without alternatives. A negated
 * term, an OR or a group may let other mail through, so it guarantees nothing.
 */
export function mailCategory(query: unknown): MailCategory | null {
  if (typeof query !== 'string' || !query.trim()) return null
  const folded = fold(query)

  if (/\bor\b|[{}()|]/u.test(folded)) return null
  const tokens = folded.split(/\s+/u).filter(Boolean)
  let found: MailCategory | null = null

  tokens.forEach((token, index) => {
    if (tokens[index - 1] === 'not') return
    const term = /^subject:"?(fatura|renovacao)"?$/u.exec(token)?.[1]

    if (term === 'renovacao') found = 'renewal'
    else if (term === 'fatura') found ??= 'invoice'
  })

  return found
}
