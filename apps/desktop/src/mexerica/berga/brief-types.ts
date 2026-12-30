import type { DirectorBriefLine } from './director/director-types.ts'

export type BriefSource = 'calendar' | 'email' | 'git' | 'tasks' | 'decisions'
export type BriefSourceState = 'off' | 'watching' | 'paused' | 'no_trigger' | 'no_links'
export const BRIEF_SOURCES = ['calendar', 'email', 'git'] as const
export type OptInSource = (typeof BRIEF_SOURCES)[number]

export type BriefItem = {
  id: string
  title: string
  /** Already holds the suggestion, when there is one. */
  detail: string
  sessionId?: string
  meetingAgenda?: MeetingAgendaOffer
  at: string
  /** Critical and allowed to interrupt now. */
  urgent: boolean
  /** Critical, but held by quiet hours or focus. */
  held: boolean
  source?: BriefSource
  kind?: string
  verified: string[]
  unverified: string[]
  suggestion?: string
  /** The Director's summary (`kind: 'director'`); an older server sends none. */
  director?: { lines: DirectorBriefLine[] }
  /** The summary is, or is about to be, less than daily. */
  keepDaily?: boolean
  /** The answers that teach Berga about notices like this one; an older server sends none. */
  answers?: BriefAnswer[]
  replyRevision?: string
}

export type MeetingAgendaOffer = { id: string; label: string; ready: boolean }
export type MeetingAgendaDraft = {
  id: string
  title: string
  estimate: string
  body: string
  revision: number
  conflict?: string
}
export type MeetingAgendaChange = { id: string } & (
  { intent: 'prepare' | 'open' } | { intent: 'save'; revision: number; body: string }
)
export const MEETING_AGENDA_LIMIT = 5000

/** Show it when it happens, keep it for the daily summary, or do not show it. */
export const BRIEF_ANSWERS = ['earlier', 'later', 'never'] as const
export type BriefAnswer = (typeof BRIEF_ANSWERS)[number]

/** A rule born from two equal answers. */
export type LearnedRule = {
  id: string
  kind: 'mail' | 'meeting' | 'git_recovered'
  /** The Trigger it covers. */
  name?: string
  answer: BriefAnswer
  confirmed?: boolean
  /** Notices it is holding back now. */
  silenced: number
}

export type BriefPreferences = {
  calendar: boolean
  email: boolean
  git: boolean
  /** Minutes after local midnight, 0..1439; equal start and end mean no quiet hours. */
  quietStart: number
  quietEnd: number
  timeZone: string
  focus: boolean
  /** A daily summary of the person's tasks. */
  digest: boolean
  /** Every day, even unread; absent on a server that cannot keep it so. */
  keepDaily?: boolean
}

export type Brief = {
  autonomySuggested?: boolean
  items: BriefItem[]
  /** Notices kept for the daily summary. */
  later: BriefItem[]
  /** What Berga learned from the answers; absent on a server that does not learn. */
  learned?: LearnedRule[]
  /** The rule this answer completed. */
  ruleCreated?: string
  noticeReply?: NoticeReply
  preferences: BriefPreferences
  /** False until the person saved any preference. */
  preferencesSaved: boolean
  sources: Record<OptInSource, BriefSourceState>
  /** Inside quiet hours now. */
  quiet: boolean
  /** Some notice may interrupt now. */
  interrupt: boolean
  cadence: { everyDays: number; ignored: number }
}

export type NoticeReply =
  | { status: 'unclear' | 'postponed' }
  | { status: 'confirm'; token: string; subject: Pick<LearnedRule, 'kind' | 'name'> }
