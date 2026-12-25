// Main's checks on the Director's writes: only what the contract names leaves for the server.
import {
  DECISION_ID,
  DIRECTOR_DECISIONS,
  DIRECTOR_EFFORTS,
  DIRECTOR_ENGINES,
  DIRECTOR_LESSON_CONFIDENCES,
  DIRECTOR_LESSON_SCOPES,
  DIRECTOR_LIMIT_GUARDS,
  DIRECTOR_LIMITS,
  DIRECTOR_MODES,
  RUNTIME_ID,
} from './director-types.ts'

import type { BergaHttpRequest } from '../types.ts'
import type {
  DirectorFocus,
  DirectorLessonPatch,
  DirectorModel,
  DirectorOperation,
  DirectorSettingsPatch,
} from './director-types.ts'

type Op<K extends DirectorOperation['kind']> = Extract<DirectorOperation, { kind: K }>

const INVALID = 'Invalid director settings'
const INVALID_LESSON = 'Invalid director lesson'
const ID = /^[\w.:-]{1,128}$/u
const LOCALE_ID = /^[a-zA-Z0-9_-]{1,35}$/u

function fail(message = INVALID): never {
  throw new Error(message)
}

function int(value: unknown, { min, max }: { min: number; max: number }): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max)
    fail()

  return value
}

const one = <T extends string>(values: readonly T[], value: unknown): T =>
  values.find((entry) => entry === value) ?? fail()

function id(value: unknown, message = 'Invalid id'): string {
  if (typeof value !== 'string' || !ID.test(value)) fail(message)

  return value
}

const ids = (value: unknown) =>
  Array.isArray(value) && value.length <= 200 ? value.map((entry) => id(entry)) : fail()

function model(raw: unknown): DirectorModel {
  if (!raw || typeof raw !== 'object') fail()
  const value = raw as Record<string, unknown>

  if (value.engine === 'berga') return { engine: 'berga' }
  const engine = one(DIRECTOR_ENGINES, value.engine)
  const out: DirectorModel = { engine }

  if (value.model !== undefined) {
    if (typeof value.model !== 'string' || !value.model.trim() || value.model.length > 200) fail()
    out.model = value.model.trim()
  }
  if (value.runtimeId !== undefined || engine === 'mexerica-engine') {
    if (
      engine !== 'mexerica-engine' ||
      !out.model ||
      /\p{Cc}/u.test(out.model) ||
      value.effort !== undefined ||
      typeof value.runtimeId !== 'string' ||
      !RUNTIME_ID.test(value.runtimeId)
    )
      fail()
    out.runtimeId = value.runtimeId
  }
  if (value.effort !== undefined) out.effort = one(DIRECTOR_EFFORTS, value.effort)

  return out
}

function models(value: unknown): DirectorModel[] {
  if (!Array.isArray(value) || !value.length || value.length > DIRECTOR_LIMITS.models) fail()

  return value.map(model)
}

function focus(value: unknown): DirectorFocus {
  const raw = (value ?? {}) as Record<string, unknown>

  if (raw.kind === 'all') return { kind: 'all' }
  if (raw.kind === 'pinned') return { kind: 'pinned', sessionIds: ids(raw.sessionIds) }
  if (raw.kind === 'projects') return { kind: 'projects', projectIds: ids(raw.projectIds) }

  return fail()
}

function textOrDefault(value: unknown, max: number): string | null {
  if (value === null) return null
  if (typeof value !== 'string' || value.length > max) fail()

  return value
}

const FIELDS: Record<
  Exclude<keyof DirectorSettingsPatch, 'revision'>,
  (value: unknown) => unknown
> = {
  mode: (value) => one(DIRECTOR_MODES, value),
  intervalMinutes: (value) => int(value, DIRECTOR_LIMITS.interval),
  dailyModelWakeLimit: (value) => int(value, DIRECTOR_LIMITS.modelWakes),
  dailyNoticeLimit: (value) => int(value, DIRECTOR_LIMITS.notices),
  models,
  decisionConnection: (value) =>
    value === null || (typeof value === 'string' && DECISION_ID.test(value)) ? value : fail(),
  decisionModel: (value) => (value === null ? null : one(DIRECTOR_DECISIONS, value)),
  focus,
  offerOpenChat: (value) => (typeof value === 'boolean' ? value : fail()),
  role: (value) => textOrDefault(value, DIRECTOR_LIMITS.role),
  wakeMessage: (value) => textOrDefault(value, DIRECTOR_LIMITS.wakeMessage),
  compactionPercent: (value) => int(value, DIRECTOR_LIMITS.compaction),
  limitGuard: (value) => one(DIRECTOR_LIMIT_GUARDS, value),
  locale: (value) => (typeof value === 'string' && LOCALE_ID.test(value) ? value : fail()),
}

export function directorSettingsBody(input: unknown): DirectorSettingsPatch {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail()
  const raw = input as Record<string, unknown>
  const out: Record<string, unknown> = {
    revision: int(raw.revision, { min: 0, max: Number.MAX_SAFE_INTEGER }),
  }
  let changed = false

  for (const [key, check] of Object.entries(FIELDS)) {
    if (raw[key] === undefined) continue
    out[key] = check(raw[key])
    if (key !== 'locale') changed = true
  }
  if (!changed || (out.decisionConnection && out.decisionModel)) fail()

  return out as DirectorSettingsPatch
}

function lessonText(value: unknown, max: number = DIRECTOR_LIMITS.lessonText): string {
  if (typeof value !== 'string') fail(INVALID_LESSON)
  const trimmed = value.trim()

  if (!trimmed || trimmed.length > max) fail(INVALID_LESSON)

  return trimmed
}

function lessonTarget(raw: Record<string, unknown>, out: DirectorLessonPatch) {
  if (raw.sessionId !== undefined) out.sessionId = id(raw.sessionId)
  if (raw.projectId !== undefined) out.projectId = id(raw.projectId)
}

function nullableField<T>(value: unknown, partial: boolean, parse: (raw: unknown) => T): T | null {
  if (value === null) return partial ? null : fail(INVALID_LESSON)

  return parse(value)
}

function lessonGrounding(raw: Record<string, unknown>, out: DirectorLessonPatch, partial: boolean) {
  if (raw.evidence !== undefined)
    out.evidence = nullableField(raw.evidence, partial, (value) =>
      lessonText(value, DIRECTOR_LIMITS.lessonEvidence),
    )
  if (raw.confidence !== undefined)
    out.confidence = nullableField(
      raw.confidence,
      partial,
      (value) =>
        DIRECTOR_LESSON_CONFIDENCES.find((entry) => entry === value) ?? fail(INVALID_LESSON),
    )
  if (raw.confounded !== undefined)
    out.confounded = nullableField(raw.confounded, partial, (value) =>
      typeof value === 'boolean' ? value : fail(INVALID_LESSON),
    )
}

export function directorLessonBody(input: unknown, partial: boolean): DirectorLessonPatch {
  if (!input || typeof input !== 'object') fail(INVALID_LESSON)
  const raw = input as Record<string, unknown>
  const out: DirectorLessonPatch = {}
  const wanted = (key: string) => raw[key] !== undefined || !partial

  if (wanted('scope')) out.scope = one(DIRECTOR_LESSON_SCOPES, raw.scope)
  if (wanted('words')) out.words = lessonText(raw.words)
  if (wanted('meaning')) out.meaning = lessonText(raw.meaning)
  lessonTarget(raw, out)
  lessonGrounding(raw, out, partial)
  const missing =
    (out.scope === 'task' && !out.sessionId) || (out.scope === 'project' && !out.projectId)

  if ((missing && !partial) || !Object.keys(out).length) fail(INVALID_LESSON)

  return out
}

function wakeRequest(base: string, op: Op<'directorWake'>): BergaHttpRequest {
  const kind = one(['now', 'sweep'] as const, op.wake)
  const locale = typeof op.locale === 'string' && LOCALE_ID.test(op.locale) ? op.locale : undefined

  return {
    method: 'POST',
    path: `${base}/director/wake`,
    body: { kind, ...(locale ? { locale } : {}) },
  }
}

export function directorRequest(base: string, op: DirectorOperation): BergaHttpRequest {
  const root = `${base}/director`

  switch (op.kind) {
    case 'director':
      return { method: 'GET', path: root }
    case 'directorSetSettings':
      return { method: 'PUT', path: `${root}/settings`, body: directorSettingsBody(op.settings) }
    case 'directorWake':
      return wakeRequest(base, op)
    case 'directorReset':
      return { method: 'POST', path: `${root}/reset`, body: {} }
    case 'directorLog':
      return { method: 'GET', path: `${root}/log` }
    case 'directorLessons':
      return { method: 'GET', path: `${root}/lessons` }
    case 'directorAddLesson':
      return { method: 'POST', path: `${root}/lessons`, body: directorLessonBody(op.lesson, false) }
    case 'directorEditLesson':
      return {
        method: 'PUT',
        path: `${root}/lessons/${encodeURIComponent(id(op.id))}`,
        body: directorLessonBody(op.lesson, true),
      }
    case 'directorRemoveLesson':
      return { method: 'DELETE', path: `${root}/lessons/${encodeURIComponent(id(op.id))}` }
  }
}
