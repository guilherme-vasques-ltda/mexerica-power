import { parseDirectorBrief } from './director/parse-director.ts'
import { isRaw, list, optional, present, strings, text } from './parse-raw.ts'
import { BRIEF_ANSWERS, isMinute } from './types.ts'

import type { Raw } from './parse-raw.ts'
import type {
  Brief,
  BriefItem,
  BriefSource,
  BriefSourceState,
  LearnedRule,
  NoticeReply,
  MeetingAgendaDraft,
  RouteRuntime,
  RouteView,
} from './types.ts'

const minuteOr = (value: unknown, fallback: number) => (isMinute(value) ? value : fallback)

const SOURCE_STATES: readonly BriefSourceState[] = [
  'off',
  'watching',
  'paused',
  'no_trigger',
  'no_links',
]
const state = (raw: unknown) => SOURCE_STATES.find((entry) => entry === raw) ?? 'off'
const count = (raw: unknown, fallback: number) =>
  typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : fallback

const number = (raw: unknown) => (typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined)

const ITEM_SOURCES: readonly BriefSource[] = ['calendar', 'email', 'git', 'tasks', 'decisions']

function parseBriefItem(raw: Raw): BriefItem | null {
  const itemId = text(raw.id)

  if (!itemId) return null
  const source = ITEM_SOURCES.find((value) => value === raw.source)
  const director = raw.kind === 'director' ? parseDirectorBrief(raw.director) : undefined
  const answers = BRIEF_ANSWERS.filter((answer) => strings(raw.answers).includes(answer))
  const revision = text(raw.replyRevision)
  const agenda = raw.kind === 'meeting' && isRaw(raw.meetingAgenda) ? raw.meetingAgenda : undefined
  const agendaId = text(agenda?.id)
  const agendaLabel = text(agenda?.label)

  return optional(
    {
      id: itemId,
      title: text(raw.title) ?? '',
      detail: text(raw.detail) ?? '',
      at: text(raw.at) ?? '',
      urgent: raw.urgent === true,
      held: raw.held === true,
      verified: strings(raw.verified),
      unverified: strings(raw.unverified),
      ...(source ? { source } : {}),
      ...(director ? { director } : {}),
      ...(answers.length > 0 ? { answers } : {}),
      ...(raw.keepDaily === true ? { keepDaily: true } : {}),
      ...(revision &&
      /^[\da-f]{64}$/u.test(revision) &&
      answers.includes('never') &&
      raw.urgent !== true &&
      raw.held !== true
        ? { replyRevision: revision }
        : {}),
      ...(agendaId && agendaLabel
        ? {
            meetingAgenda: { id: agendaId, label: agendaLabel, ready: agenda?.ready === true },
          }
        : {}),
    },
    raw,
    ['sessionId', 'kind', 'suggestion'],
  )
}

export function parseMeetingAgenda(value: unknown): MeetingAgendaDraft {
  const raw = isRaw(value) && isRaw(value.meetingAgendaDraft) ? value.meetingAgendaDraft : {}
  const { id, title, estimate, body, revision } = raw

  if (
    typeof id !== 'string' ||
    typeof title !== 'string' ||
    typeof estimate !== 'string' ||
    typeof body !== 'string' ||
    typeof revision !== 'number' ||
    !Number.isSafeInteger(revision) ||
    revision < 1
  )
    throw new Error('Invalid meeting agenda')

  return optional({ id, title, estimate, body, revision }, raw, ['conflict'])
}

const RULE_KINDS = ['mail', 'meeting', 'git_recovered'] as const

function parseLearned(raw: Raw): LearnedRule | null {
  const id = text(raw.id)
  const kind = RULE_KINDS.find((entry) => entry === raw.kind)
  const answer = BRIEF_ANSWERS.find((entry) => entry === raw.answer)

  if (!id || !kind || !answer) return null

  return optional(
    {
      id,
      kind,
      answer,
      silenced: count(raw.silenced, 0),
      ...(raw.confirmed === true ? { confirmed: true } : {}),
    },
    raw,
    ['name'],
  )
}

function parseReply(value: unknown): NoticeReply | undefined {
  if (!isRaw(value)) return undefined
  if (value.status === 'unclear' || value.status === 'postponed') return { status: value.status }
  if (value.status !== 'confirm' || !isRaw(value.subject)) return undefined

  const subject = value.subject
  const token = text(value.token)
  const kind = RULE_KINDS.find((entry) => entry === subject.kind)

  return token && kind
    ? { status: 'confirm', token, subject: optional({ kind }, subject, ['name']) }
    : undefined
}

export function parseBrief(value: unknown): Brief {
  if (!isRaw(value) || !Array.isArray(value.items)) throw new Error('Invalid brief')
  const prefs = isRaw(value.preferences) ? value.preferences : {}
  const sources = isRaw(value.sources) ? value.sources : {}
  const cadence = isRaw(value.cadence) ? value.cadence : {}
  const items = list(value.items).map(parseBriefItem).filter(present)

  const ruleCreated = text(value.ruleCreated)
  const noticeReply = parseReply(value.noticeReply)

  return {
    items,
    later: list(value.later).map(parseBriefItem).filter(present),
    ...(Array.isArray(value.learned) && {
      learned: list(value.learned).map(parseLearned).filter(present),
    }),
    ...(ruleCreated ? { ruleCreated } : {}),
    ...(noticeReply ? { noticeReply } : {}),
    ...(typeof value.autonomySuggested === 'boolean' && {
      autonomySuggested: value.autonomySuggested,
    }),
    preferences: {
      calendar: prefs.calendar === true,
      email: prefs.email === true,
      git: prefs.git === true,
      focus: prefs.focus === true,
      digest: prefs.digest !== false,
      ...(typeof prefs.keepDaily === 'boolean' && { keepDaily: prefs.keepDaily }),
      quietStart: minuteOr(prefs.quietStart, 1320),
      quietEnd: minuteOr(prefs.quietEnd, 480),
      timeZone: text(prefs.timeZone) ?? '',
    },
    preferencesSaved: value.preferencesSaved === true,
    sources: {
      calendar: state(sources.calendar),
      email: state(sources.email),
      git: state(sources.git),
    },
    quiet: value.quiet === true,
    interrupt: value.interrupt === true || items.some((item) => item.urgent),
    cadence: { everyDays: count(cadence.everyDays, 1), ignored: count(cadence.ignored, 0) },
  }
}

function parsePolicy(policy: Raw): NonNullable<RouteView['policy']> {
  const runs = number(policy.maxRunsPerMonth)
  const cost = number(policy.maxCostUsdPerMonth)

  return {
    runtimeIds: strings(policy.runtimeIds),
    models: strings(policy.models),
    ...optional({}, policy, ['model', 'effort', 'summary', 'updatedAt']),
    ...(runs ? { maxRunsPerMonth: runs } : {}),
    ...(cost ? { maxCostUsdPerMonth: cost } : {}),
    capabilities: strings(policy.capabilities),
  }
}

function parseRuntime(raw: Raw): RouteRuntime {
  return optional(
    {
      runtimeId: text(raw.runtimeId) ?? '',
      label: text(raw.label) ?? '',
      provider: text(raw.provider) ?? '',
      kind: text(raw.kind) ?? '',
      ready: raw.ready === true,
      current: raw.current === true,
      allowed: raw.allowed === true,
    },
    raw,
    ['unavailable'],
  )
}

function parseUsage(usage: Raw): RouteView['usage'] {
  const cost = number(usage.measuredCostUsd)

  return {
    month: text(usage.month) ?? '',
    runs: number(usage.runs) ?? 0,
    unmeasuredTurns: number(usage.unmeasuredTurns) ?? 0,
    ...(cost === undefined ? {} : { measuredCostUsd: cost }),
  }
}

export function parseRouteView(value: unknown): RouteView {
  if (!isRaw(value) || typeof value.revision !== 'number') throw new Error('Invalid route')

  return {
    botId: text(value.botId) ?? '',
    revision: value.revision,
    rule: text(value.rule) ?? '',
    policy: isRaw(value.policy) ? parsePolicy(value.policy) : null,
    runtimes: list(value.runtimes).map(parseRuntime),
    usage: parseUsage(isRaw(value.usage) ? value.usage : {}),
    receipts: list(value.receipts).map((raw) =>
      optional({ at: text(raw.at) ?? '', reason: text(raw.reason) ?? '' }, raw, [
        'runtime',
        'model',
        'effort',
      ]),
    ),
  }
}
