// Whether a notice may ring now (MEP-1773): the one rule the server and the Desktop share. It only
// decides about sound, banners and pushes; the Inbox and the unread count never depend on it.

/** What a notice is about. Whoever raises one says which. */
export const NOTICE_KINDS = [
  /** A Bot stopped and waits for the person: a question, an approval, a sign-in. */
  'needs_you',
  'finished',
  'failed',
  'mention',
  /** A code review or pull request. */
  'review',
  /** Automations and reminders. */
  'routine',
  'computer',
  /** Account security, or someone taking over this computer. */
  'security',
  'other',
] as const

export type NoticeKind = (typeof NOTICE_KINDS)[number]

/** Silenced with no end: until the person turns it off. */
export const SILENCED_BY_HAND = 'manual'

/** A silence as it is saved: an ISO date, `manual`, or null when off. */
export type SilencedUntil = string | null

export const SILENCE_CHOICES = ['one_hour', 'two_hours', 'morning', 'manual'] as const
export type SilenceChoice = (typeof SILENCE_CHOICES)[number]

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY_MINUTES = 24 * 60
const MORNING = 8 * 60

/** The longest silence with an end: a whole day, plus the hour a clock change can add. */
export const MAX_SILENCE_MS = 25 * HOUR

const ALWAYS: ReadonlySet<NoticeKind> = new Set(['needs_you', 'security'])

/**
 * The silence still in force, or null. A date that passed, cannot be read or is further than any
 * choice reaches counts as off, so a wrong clock never mutes everything.
 */
export function activeSilence(value: unknown, now: Date): SilencedUntil {
  if (typeof value !== 'string') return null
  if (value === SILENCED_BY_HAND) return value
  const left = Date.parse(value) - now.getTime()

  return left > 0 && left <= MAX_SILENCE_MS ? value : null
}

export function mayNotifyNow(notice: {
  kind: NoticeKind
  silencedUntil: unknown
  now: Date
}): boolean {
  return ALWAYS.has(notice.kind) || activeSilence(notice.silencedUntil, notice.now) === null
}

function localMinutes(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at)
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0)

  return read('hour') * 60 + read('minute')
}

/** The next 8:00 in `timeZone`, right across a clock change. */
function nextMorning(now: Date, timeZone: string): Date {
  const minute = new Date(Math.floor(now.getTime() / MINUTE) * MINUTE)
  const wait = (MORNING - localMinutes(minute, timeZone) + DAY_MINUTES) % DAY_MINUTES
  const guess = new Date(minute.getTime() + (wait || DAY_MINUTES) * MINUTE)
  // A clock change in between leaves the guess an hour or less off.
  const off = MORNING - localMinutes(guess, timeZone)

  return new Date(guess.getTime() + off * MINUTE)
}

/** What to save for the person's choice. `timeZone` is theirs: only 8:00 depends on it. */
export function silenceEnd(choice: SilenceChoice, now: Date, timeZone: string): string {
  switch (choice) {
    case 'one_hour':
      return new Date(now.getTime() + HOUR).toISOString()
    case 'two_hours':
      return new Date(now.getTime() + 2 * HOUR).toISOString()
    case 'morning':
      return nextMorning(now, timeZone).toISOString()
    case 'manual':
      return SILENCED_BY_HAND
  }
}
