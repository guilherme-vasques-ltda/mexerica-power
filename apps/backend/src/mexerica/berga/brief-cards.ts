// The BERGA brief's cards, written from a signal or a count without AI. Each says what its
// source confirmed and what it did not, and offers a next step without taking it.
import { MINUTE, meetingPhase } from './brief-policy'

import type { BriefTextKey, BriefWords } from './brief-copy'
import type { PreMeetingPrep } from './brief-meeting-prep'
import type { BriefPreferences, BriefSource, SummaryPace } from './brief-policy'
import type { BriefSignal } from './brief-store'
import type {
  BriefSourceState,
  Decisions,
  Draft,
  GitResource,
  TaskCounts,
  TriggerCheck,
} from './brief-types'
import type { PullHealth } from '@/lib/agent/github-pull-health'

export function meetingDraft(
  signal: BriefSignal,
  check: NonNullable<TriggerCheck>,
  prefs: BriefPreferences,
  now: Date,
  { say, time, list }: BriefWords,
  prep?: PreMeetingPrep,
): Draft | null {
  const id = (variant: string) => `s.${String(signal._id)}.${variant}`
  const limit = check.status === 'paused' ? [say('triggerLimit')] : []

  if (signal.kind === 'meeting_changed') {
    if (now.getTime() - signal.receivedAt.getTime() > 2 * 60 * MINUTE) return null

    return {
      id: id('changed'),
      title: say('changedTitle'),
      detail: say('changedDetail'),
      at: signal.receivedAt.toISOString(),
      source: 'calendar',
      kind: 'meeting_changed',
      critical: false,
      verified: [say('changedSeen')],
      unverified: [say('changedWhat'), say('changedWhen'), ...limit],
    }
  }
  if (signal.kind !== 'meeting') return null
  const unverified = [say('meetingContent'), say('meetingAccepted'), ...limit]

  if (!signal.startsAt) {
    if (now.getTime() - signal.receivedAt.getTime() > 15 * MINUTE) return null

    return {
      id: id('soon'),
      title: say('soonTitle'),
      detail: say('soonDetail', { time: time(signal.receivedAt, prefs.timeZone) }),
      at: signal.receivedAt.toISOString(),
      source: 'calendar',
      kind: 'meeting',
      critical: false,
      verified: [say('meetingSeen')],
      unverified: [say('soonExact'), ...unverified],
    }
  }
  const phase = meetingPhase(signal.startsAt, now)

  // Started (or past) meetings make no further noise.
  if (phase === 'started') return null
  const n = Math.ceil((signal.startsAt.getTime() - now.getTime()) / MINUTE)
  const starts = time(signal.startsAt, prefs.timeZone)
  const leads = list([...(signal.leads ?? [])].sort((a, b) => b - a))
  const recapBullets = prep?.bullets ?? []
  const notes = recapBullets.map((bullet) => `• ${bullet}`).join(' ')
  const recap = notes ? [say('recap', { notes })] : []
  const detail =
    phase === 'imminent'
      ? [say('imminentDetail', { time: starts })]
      : [say('upcomingDetail', { time: starts, n, leads }), say('agendaTip')]

  return {
    id: id(phase),
    title: phase === 'imminent' ? say('meetingIn', { n }) : say('meetingAt', { time: starts }),
    detail: [...detail, ...recap].join(' '),
    at: signal.startsAt.toISOString(),
    source: 'calendar',
    kind: 'meeting',
    critical: phase === 'imminent',
    verified: [say('meetingSeen'), say('meetingUnchanged'), ...(notes ? [say('recapSeen')] : [])],
    unverified: [say('callLink'), ...unverified],
    ...(phase === 'soon' ? { suggestion: say('agendaTip') } : {}),
  }
}

/** The very word the person's filter looks for, so it reads the same in every language. */
const FILTER_WORD = { invoice: 'fatura', renewal: 'renovação' } as const

export function mailDraft(
  signal: BriefSignal,
  check: NonNullable<TriggerCheck>,
  { say }: BriefWords,
): Draft | null {
  const n = signal.count ?? 0

  if (signal.kind !== 'mail' || n < 1) return null
  // The category holds only while the Trigger keeps the query that guaranteed it.
  const category =
    signal.category && check.configRevision === (signal.configRevision ?? 0)
      ? signal.category
      : undefined
  const word = category && FILTER_WORD[category]
  const arrived = say(check.status === 'paused' ? 'mailPaused' : 'mailArrived')

  return {
    id: `s.${String(signal._id)}.n${String(n)}`,
    title: say('mailTitle', { n, name: check.name }),
    detail: [
      arrived,
      ...(word ? [say('mailCategory', { word }), say('mailTip')] : [say('mailOpen')]),
    ].join(' '),
    at: signal.receivedAt.toISOString(),
    source: 'email',
    kind: 'mail',
    critical: false,
    verified: [say('mailSeen'), say('mailFilter'), ...(word ? [say('mailSubject', { word })] : [])],
    unverified: [say('mailContent'), say('mailAmount'), say('mailNothing')],
    ...(word ? { suggestion: say('mailTip') } : {}),
  }
}

const HEALTH_TEXT = {
  checks_failed: 'gitFailed',
  changes_requested: 'gitChanges',
  conflict: 'gitConflict',
} as const satisfies Record<PullHealth, BriefTextKey>

const SETTLED_TEXT: Partial<Record<string, BriefTextKey>> = {
  merged: 'gitMerged',
  closed: 'gitClosed',
}

export function gitDraft(
  signal: BriefSignal,
  resource: GitResource,
  { say }: BriefWords,
): Draft | null {
  const round = String(signal.round ?? 0)
  const base = {
    at: signal.receivedAt.toISOString(),
    source: 'git' as const,
    critical: false,
    verified: [say('gitSeen')],
    unverified: [say('gitOthers'), say('gitContent')],
  }

  if (resource.state === 'open' && resource.health) {
    return {
      ...base,
      id: `s.${String(signal._id)}.${round}-${resource.health}`,
      title: say('gitBlocked', { name: resource.title }),
      detail: say(HEALTH_TEXT[resource.health]),
      kind: 'git_blocked',
    }
  }
  if (!signal.blocked) return null

  return {
    ...base,
    id: `s.${String(signal._id)}.${round}-${resource.state}-ok`,
    title: say('gitClear', { name: resource.title }),
    detail: say(SETTLED_TEXT[resource.state] ?? 'gitResolved'),
    kind: 'git_recovered',
  }
}

export function sourceDraft(
  source: BriefSource,
  state: BriefSourceState,
  now: Date,
  { say }: BriefWords,
): Draft | null {
  if (state === 'off' || state === 'watching') return null
  const why = {
    paused: 'sourcePaused',
    no_trigger: source === 'calendar' ? 'noMeetingTrigger' : 'noMailTrigger',
    no_links: 'noLinks',
  } as const
  const name = source === 'git' ? 'GitHub' : say(source)

  return {
    id: `source.${source}.${state}`,
    title: say('sourceTitle', { source: name }),
    detail: `${say(why[state])} ${say('sourceNote')}`,
    at: now.toISOString(),
    source,
    kind: 'source_limit',
    critical: false,
    verified: [],
    unverified: [say('sourceNews')],
  }
}

export function decisionsDraft(decisions: Decisions, { say }: BriefWords): Draft | null {
  if (decisions.count < 1 || !decisions.latest) return null

  return {
    id: `decisions.${String(decisions.count)}-${String(decisions.latest.getTime())}`,
    title: say('decisionsTitle', { n: decisions.count }),
    detail: say('decisionsDetail'),
    ...(decisions.sessionId ? { sessionId: decisions.sessionId } : {}),
    at: decisions.latest.toISOString(),
    source: 'decisions',
    kind: 'decisions',
    critical: false,
    verified: [say('decisionsSeen')],
    unverified: [],
  }
}

/** "Blocked: 2 · Failed: 1", without the ones at zero: no plural to agree with. */
export const countLine = (
  { say }: BriefWords,
  counts: readonly (readonly [BriefTextKey, number])[],
): string[] =>
  counts.filter(([, n]) => n > 0).map(([key, n]) => say('count', { label: say(key), n }))

export function digestDraft(
  day: string,
  counts: TaskCounts,
  now: Date,
  words: BriefWords,
  later: readonly Pick<Draft, 'title'>[] = [],
  { everyDays, next }: SummaryPace = { everyDays: 1, next: 1 },
): Draft | null {
  const { say } = words
  const said = countLine(words, [
    ['blocked', counts.blocked],
    ['failed', counts.failed],
    ['waiting', counts.waiting],
    ['ready', counts.ready],
    ['done', counts.done],
  ])

  // An empty sweep says nothing rather than "all clear".
  if (said.length === 0 && later.length === 0) return null
  // Said before it gets rarer, and while it stays rare.
  const slowing = next > everyDays ? [say('digestSlowing', { n: next })] : []
  const slowed = next === everyDays && everyDays > 1 ? [say('digestSlowed', { n: everyDays })] : []
  const pace = [...slowing, ...slowed]
  const titles = later.map((card) => card.title).join('; ')

  return {
    id: `digest.${day}`,
    title: say(said.length ? 'jobsTitle' : 'dayTitle'),
    detail: [
      ...said,
      ...(said.length ? [say('digestWindow')] : []),
      ...(titles ? [say('digestKept', { titles })] : []),
      ...pace,
    ].join(' · '),
    ...(counts.sessionId ? { sessionId: counts.sessionId } : {}),
    at: now.toISOString(),
    source: 'tasks',
    kind: 'digest',
    critical: false,
    ...(pace.length ? { keepDaily: true as const } : {}),
    verified: [say('digestSeen')],
    unverified: [say('digestMissing')],
  }
}
