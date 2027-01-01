// Shapes of the BERGA brief: what the API returns and the reads it is built from.
import type { BriefWords } from './brief-copy'
import type { BriefAnswer } from './brief-learning'
import type { PreMeetingPrep } from './brief-meeting-prep'
import type { BriefPreferences, BriefSource } from './brief-policy'
import type { BriefScope, BriefSignal } from './brief-store'
import type { DirectorLine } from './director-store'
import type { SilencedUntil } from '../../../../../packages/notice-rule/src/notice-rule.ts'
import type { PullHealth } from '@/lib/agent/github-pull-health'

export type BergaBriefItem = {
  /** Stable per subject and revision: a new phase, count or state gets a new id. */
  id: string
  title: string
  detail: string
  sessionId?: string
  at: string
  /** Time-critical and allowed to interrupt now (outside quiet hours and focus). */
  urgent: boolean
  /** Time-critical but held by quiet hours or focus: listed, never interrupting. */
  held: boolean
  source: BriefSource | 'tasks' | 'decisions'
  kind:
    | 'meeting'
    | 'meeting_changed'
    | 'mail'
    | 'git_blocked'
    | 'git_recovered'
    | 'digest'
    | 'decisions'
    | 'source_limit'
    | 'director'
  /** What the source confirmed. */
  verified: string[]
  /** What was not read or not confirmed, so the card claims nothing more. */
  unverified: string[]
  /** A next step to offer, already part of `detail`; never an action taken. */
  suggestion?: string
  /** The Director's summary lines, on its card only. */
  director?: { lines: DirectorLine[] }
  /** On a summary that is, or is about to be, less than daily: the app may offer to keep it daily. */
  keepDaily?: true
  /** The answers that teach the brief about cards like this one; absent when it takes none. */
  answers?: readonly BriefAnswer[]
  /** Offers a written response attached to this optional notice. */
  replyRevision?: string
}

/** A notice preference, as its owner sees and undoes it. */
export type LearnedRule = {
  id: string
  kind: 'mail' | 'meeting' | 'git_recovered'
  /** The Trigger's current name, when the rule covers one. */
  name?: string
  answer: BriefAnswer
  confirmed?: true
  /** Cards it is silencing now. */
  silenced: number
  at: string
}

export type BriefSourceState = 'off' | 'watching' | 'paused' | 'no_trigger' | 'no_links'

export type NoticeReply =
  | { status: 'unclear' | 'postponed' }
  | { status: 'confirm'; token: string; subject: Pick<LearnedRule, 'kind' | 'name'> }

export type BergaBrief = {
  items: BergaBriefItem[]
  /** Cards kept for the daily summary, which counts them. */
  later: BergaBriefItem[]
  /** The rules learned from the person's answers. Its presence tells the app the server learns. */
  learned: LearnedRule[]
  /** The rule this very answer completed. */
  ruleCreated?: string
  /** Result of a written response, returned only to the request that sent it. */
  noticeReply?: NoticeReply
  preferences: BriefPreferences
  /** Whether the person ever saved preferences; until then the defaults apply. */
  preferencesSaved: boolean
  /** Per source: off, watching, or why it cannot watch (never read as "nothing new"). */
  sources: Record<BriefSource, BriefSourceState>
  quiet: boolean
  /** Whether any card may interrupt now. */
  interrupt: boolean
  /** Daily summary cadence: days between summaries and summaries ignored in a row. */
  cadence: { everyDays: number; ignored: number }
  generatedAt: string
}

export type TriggerCheck = {
  status: 'ok' | 'paused'
  name: string
  /** Only a title verified by the calendar while reading. Never the Trigger name. */
  meetingTitle?: string
  configRevision: number
  filter: string
} | null
export type GitResource = { title: string; state: string; health?: PullHealth | null }
export type TaskCounts = Record<'waiting' | 'blocked' | 'failed' | 'ready' | 'done', number> & {
  /** Private change key for the tasks counted here. Never returned to clients. */
  changeKey?: string
  /** A blocked or failed Task to open first, else the latest one. */
  sessionId?: string
}
export type Decisions = { count: number; sessionId?: string; latest?: Date }

/** The reads behind the brief, injectable for tests. */
export type BriefDeps = {
  trigger(signal: BriefSignal, scope: BriefScope): Promise<TriggerCheck>
  /** The person's Triggers behind learned rules, by id; deleted ones are missing. */
  ruleTriggers(
    scope: BriefScope,
    ids: string[],
  ): Promise<Map<string, { name: string; filter: string }>>
  gitResource(signal: BriefSignal, scope: BriefScope): Promise<GitResource | null>
  ownSessions(scope: BriefScope, sessionIds: string[]): Promise<Set<string>>
  tasks(scope: BriefScope, now: Date): Promise<TaskCounts>
  decisions(scope: BriefScope, now: Date): Promise<Decisions>
  sources(scope: BriefScope, preferences: BriefPreferences): Promise<BergaBrief['sources']>
  director(scope: BriefScope, now: Date, words: BriefWords): Promise<Draft | null>
  /** Until when the person silenced their notices, in every team. */
  silencedUntil(userId: string): Promise<SilencedUntil>
  meetingPrep?(scope: BriefScope, meetingTitle: string): Promise<PreMeetingPrep>
}

/** A card before quiet hours, focus and dismissals are applied. */
export type Draft = Omit<BergaBriefItem, 'urgent' | 'held' | 'answers'> & { critical: boolean }

/** A card with what its owner said about it. */
export type Listed = Draft & {
  dismissed: boolean
  /** The original name used in a saved notice, independent of the app's language. */
  sourceTitle?: string
  answered?: BriefAnswer
  /** The rule that would cover it, for cards that take answers. */
  ruleKey?: string
  /** What counts as one notice: both alerts of a meeting are the same. */
  subject?: string
}

export type Placed = { shown: Listed[]; later: Listed[]; learned: LearnedRule[] }
