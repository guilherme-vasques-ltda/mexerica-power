// What the server returned for the Director, kept to the contract: anything missing or out of
// range falls back to the server's own default, so an older or newer server never breaks the window.
import { isRaw, list, optional, strings, text } from '../parse-raw.ts'

import {
  DECISION_ID,
  DECISION_ROUTES,
  DIRECTOR_DECISIONS,
  DIRECTOR_EFFORTS,
  DIRECTOR_ENGINES,
  DIRECTOR_LESSON_CONFIDENCES,
  DIRECTOR_LESSON_SCOPES,
  DIRECTOR_LIMIT_GUARDS,
  DIRECTOR_LIMITS,
  DIRECTOR_MODES,
  DIRECTOR_OUTCOMES,
  DIRECTOR_VERDICTS,
  RUNTIME_ID,
} from './director-types.ts'

import type { Raw } from '../parse-raw.ts'
import type {
  DirectorBriefLine,
  DirectorFocus,
  DirectorLesson,
  DirectorLogEntry,
  DirectorModel,
  DirectorStatus,
  DirectorView,
} from './director-types.ts'

const pick = <T extends string>(values: readonly T[], raw: unknown): T | undefined =>
  values.find((value) => value === raw)

function bounded(
  raw: unknown,
  { min, max, fallback }: { min: number; max: number; fallback: number },
) {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= min && raw <= max
    ? raw
    : fallback
}

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

const count = (raw: unknown) =>
  typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : 0

/** One model in the list; an unknown engine is left out and a max or ultra level is dropped. */
export function parseDirectorModel(raw: unknown): DirectorModel | null {
  if (!isRaw(raw)) return null
  if (raw.engine === 'berga') return { engine: 'berga' }
  const engine = pick(DIRECTOR_ENGINES, raw.engine)

  if (!engine) return null
  const model = text(raw.model)?.trim()
  const effort = pick(DIRECTOR_EFFORTS, raw.effort)
  const runtimeId = text(raw.runtimeId)

  return {
    engine,
    ...(engine === 'mexerica-engine' && runtimeId && RUNTIME_ID.test(runtimeId)
      ? { runtimeId }
      : {}),
    ...(model && model.length <= 200 ? { model } : {}),
    ...(effort ? { effort } : {}),
  }
}

export function parseDirectorModels(raw: unknown): DirectorModel[] {
  const models = (Array.isArray(raw) ? raw : [])
    .map(parseDirectorModel)
    .filter((model): model is DirectorModel => model !== null)
    .slice(0, DIRECTOR_LIMITS.models)

  return models.length ? models : [{ engine: 'berga' }]
}

export function parseDirectorFocus(raw: unknown): DirectorFocus {
  if (!isRaw(raw)) return { kind: 'all' }
  if (raw.kind === 'pinned') return { kind: 'pinned', sessionIds: strings(raw.sessionIds) }
  if (raw.kind === 'projects') return { kind: 'projects', projectIds: strings(raw.projectIds) }

  return { kind: 'all' }
}

function parseStatus(raw: unknown): DirectorStatus {
  const status = isRaw(raw) ? raw : {}

  return optional(
    {
      tokensThisWeek: count(status.tokensThisWeek),
      lessons: count(status.lessons),
      lastOutcome: pick(DIRECTOR_OUTCOMES, status.lastOutcome),
      modelWakesToday:
        typeof status.modelWakesToday === 'number' ? count(status.modelWakesToday) : undefined,
      noticesToday:
        typeof status.noticesToday === 'number' ? count(status.noticesToday) : undefined,
    },
    status,
    ['lastWakeAt', 'nextWakeAt', 'lastSkipReason'],
  )
}

function parseProviders(value: Raw) {
  if (value.managedModels === true)
    return { managedModels: true, models: [{ engine: 'mexerica-ai' as const }] }
  const saved = text(value.decisionConnection)

  return {
    models: parseDirectorModels(value.models),
    personalModels: Array.isArray(value.personalModels)
      ? list(value.personalModels).flatMap((entry) => {
          const runtimeId = text(entry.runtimeId)
          const label = text(entry.label)?.trim()
          const models = strings(entry.models).filter((name) => name.trim() && name.length <= 200)

          return runtimeId && RUNTIME_ID.test(runtimeId) && label && models.length
            ? [{ runtimeId, label, models }]
            : []
        })
      : undefined,
    decisionConnections: Array.isArray(value.decisionConnections)
      ? list(value.decisionConnections).flatMap((entry) => {
          const id = text(entry.id)
          const route = pick(DECISION_ROUTES, entry.route)
          const label = text(entry.label)?.trim()

          return id && DECISION_ID.test(id) && route && label ? [{ id, route, label }] : []
        })
      : undefined,
    decisionConnection: saved && DECISION_ID.test(saved) ? saved : undefined,
    decisionModel: pick(DIRECTOR_DECISIONS, value.decisionModel),
    decisionModels: DIRECTOR_DECISIONS.filter((name) =>
      strings(value.decisionModels).includes(name),
    ),
  }
}

export function parseDirectorView(value: unknown): DirectorView {
  if (!isRaw(value) || typeof value.revision !== 'number' || !Number.isSafeInteger(value.revision))
    throw new Error('Invalid director')

  return {
    revision: value.revision,
    mode: pick(DIRECTOR_MODES, value.mode) ?? 'learning',
    autonomousReady: value.autonomousReady === true,
    autonomousBlockedReason: pick(
      ['disabled', 'paused', 'needs_auto_replies'] as const,
      value.autonomousBlockedReason,
    ),
    intervalMinutes: bounded(value.intervalMinutes, DIRECTOR_LIMITS.interval),
    dailyModelWakeLimit: bounded(value.dailyModelWakeLimit, DIRECTOR_LIMITS.modelWakes),
    dailyNoticeLimit: bounded(value.dailyNoticeLimit, DIRECTOR_LIMITS.notices),
    ...parseProviders(value),
    focus: parseDirectorFocus(value.focus),
    offerOpenChat: value.offerOpenChat === true,
    role: (text(value.role) ?? '').slice(0, DIRECTOR_LIMITS.role),
    roleIsDefault: value.roleIsDefault !== false,
    wakeMessage: (text(value.wakeMessage) ?? '').slice(0, DIRECTOR_LIMITS.wakeMessage),
    wakeMessageIsDefault: value.wakeMessageIsDefault !== false,
    compactionPercent: bounded(value.compactionPercent, DIRECTOR_LIMITS.compaction),
    limitGuard: pick(DIRECTOR_LIMIT_GUARDS, value.limitGuard) ?? 'auto',
    status: parseStatus(value.status),
  }
}

/** A line about one Task; one without a Task or a known verdict is not shown. */
export function parseDirectorLine(raw: Raw): DirectorBriefLine | null {
  const sessionId = text(raw.sessionId)
  const verdict = pick(DIRECTOR_VERDICTS, raw.verdict)

  if (!sessionId || !verdict) return null

  return { sessionId, verdict, title: text(raw.title) ?? '', reason: text(raw.reason) ?? '' }
}

const lines = (raw: unknown) =>
  list(raw)
    .map(parseDirectorLine)
    .filter((line): line is DirectorBriefLine => line !== null)

/** The log keeps a line about a Task the person can no longer open: its verdict, not its title. */
function parseLoggedLine(raw: Raw): DirectorBriefLine | null {
  const verdict = pick(DIRECTOR_VERDICTS, raw.verdict)

  if (!verdict) return null
  if (raw.sessionId === undefined)
    return { sessionId: '', verdict, title: '', reason: text(raw.reason) ?? '' }

  return parseDirectorLine(raw)
}

function parseLogEntry(raw: Raw): DirectorLogEntry | null {
  const id = text(raw.id)
  const kind = pick(['wake', 'settings', 'lesson', 'reset'] as const, raw.kind)

  if (!id || !kind) return null
  const via = pick(['window', 'chat', 'schedule'] as const, raw.via)
  const outcome = pick(DIRECTOR_OUTCOMES, raw.outcome)

  return optional(
    {
      id,
      kind,
      at: text(raw.at) ?? '',
      looked: count(raw.looked),
      ...(kind === 'wake' && isCount(raw.classificationCalls)
        ? { classificationCalls: raw.classificationCalls }
        : {}),
      ...(kind === 'wake' && isCount(raw.decisionChecks)
        ? { decisionChecks: raw.decisionChecks }
        : {}),
      items: list(raw.items)
        .map(parseLoggedLine)
        .filter((line): line is DirectorBriefLine => line !== null),
      ...(via ? { via } : {}),
      ...(outcome ? { outcome } : {}),
    },
    raw,
    ['note'],
  )
}

export function parseDirectorLog(value: unknown): DirectorLogEntry[] {
  if (!isRaw(value)) throw new Error('Invalid director log')

  return list(value.entries)
    .map(parseLogEntry)
    .filter((entry): entry is DirectorLogEntry => entry !== null)
    .slice(0, 50)
}

export function parseDirectorLesson(raw: unknown): DirectorLesson | null {
  if (!isRaw(raw)) return null
  const id = text(raw.id)
  const scope = pick(DIRECTOR_LESSON_SCOPES, raw.scope)

  if (!id || !scope) return null
  const evidence = text(raw.evidence)?.trim().slice(0, DIRECTOR_LIMITS.lessonEvidence)
  const confidence = pick(DIRECTOR_LESSON_CONFIDENCES, raw.confidence)

  return optional(
    {
      id,
      scope,
      words: text(raw.words) ?? '',
      meaning: text(raw.meaning) ?? '',
      ...(evidence ? { evidence } : {}),
      ...(confidence ? { confidence } : {}),
      ...(raw.confounded === true ? { confounded: true } : {}),
      createdAt: text(raw.createdAt) ?? '',
      updatedAt: text(raw.updatedAt) ?? '',
      via: raw.via === 'chat' ? ('chat' as const) : ('window' as const),
    },
    raw,
    ['sessionId', 'projectId'],
  )
}

export function parseDirectorLessons(value: unknown): DirectorLesson[] {
  if (!isRaw(value)) throw new Error('Invalid director lessons')

  return (Array.isArray(value.lessons) ? value.lessons : [])
    .map(parseDirectorLesson)
    .filter((lesson): lesson is DirectorLesson => lesson !== null)
}

export function parseDirectorLessonAnswer(value: unknown): DirectorLesson {
  const lesson = isRaw(value) ? parseDirectorLesson(value.lesson) : null

  if (!lesson) throw new Error('Invalid director lesson')

  return lesson
}

/** The brief item's Director summary; an older server sends none and the item stays a plain one. */
export function parseDirectorBrief(raw: unknown): { lines: DirectorBriefLine[] } | undefined {
  if (!isRaw(raw)) return undefined

  return { lines: lines(raw.lines).slice(0, 5) }
}
