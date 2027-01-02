import { councilRequest } from '../../../shared/mexerica/council-request.ts'

import { aloneRequest } from '../act-alone/request.ts'
import { delegationGuideRequest } from '../delegation-guide/contract.ts'

import { directorRequest } from './director/request-director.ts'
import { historyRequest } from './history/request-history.ts'
import { autopilotRequest } from './request-autopilot.ts'
import { AUTONOMY_ID, BRIEF_ANSWERS, isMinute } from './types.ts'

import type { BergaHttpRequest, BergaOperation, BriefPreferences } from './types.ts'

const ID = /^[\w.:-]{1,128}$/u
const NOTICE_ID = /^[\w.:-]{1,200}$/u
const PREFERENCE_KEYS = ['calendar', 'email', 'git', 'focus', 'digest', 'keepDaily'] as const

function checked(value: unknown, pattern: RegExp): string {
  if (typeof value !== 'string' || !pattern.test(value)) throw new Error('Invalid id')

  return value
}

const segment = (value: unknown) => encodeURIComponent(checked(value, ID))

function preferencesBody(input: unknown): Partial<BriefPreferences> {
  if (!input || typeof input !== 'object') throw new Error('Invalid preferences')
  const raw = input as Record<string, unknown>
  const out: Partial<BriefPreferences> = {}

  for (const key of PREFERENCE_KEYS) {
    const value = raw[key]

    if (typeof value === 'boolean') out[key] = value
  }
  for (const key of ['quietStart', 'quietEnd'] as const) {
    const minute = raw[key]

    if (isMinute(minute)) out[key] = minute
  }
  if (typeof raw.timeZone === 'string' && raw.timeZone.length <= 64) out.timeZone = raw.timeZone
  if (!Object.keys(out).length) throw new Error('Invalid preferences')

  return out
}

type Op<K extends BergaOperation['kind']> = Extract<BergaOperation, { kind: K }>

function towerRequest(base: string, op: Op<'tower'>): BergaHttpRequest {
  const cursor: unknown = op.cursor

  if (cursor === undefined) return { method: 'GET', path: `${base}/tower` }
  if (typeof cursor !== 'string' || cursor.length > 512) throw new Error('Invalid cursor')

  return { method: 'GET', path: `${base}/tower?${new URLSearchParams({ cursor })}` }
}

function answerRequest(base: string, op: Op<'answer'>): BergaHttpRequest {
  const accept: unknown = op.accept

  if (typeof accept !== 'boolean' && accept !== 'draft') throw new Error('Invalid answer')

  return { method: 'POST', path: `${base}/proposals/${segment(op.id)}/answer`, body: { accept } }
}

function autonomyRequest(base: string, op: Op<'autonomy'>): BergaHttpRequest {
  const id = checked(op.id, AUTONOMY_ID)
  const { revision } = op
  const decision: unknown = op.decision

  if (!Number.isSafeInteger(revision) || revision < 0) throw new Error('Invalid revision')
  if (decision !== 'enable' && decision !== 'dismiss' && decision !== 'revoke')
    throw new Error('Invalid decision')

  return { method: 'POST', path: `${base}/autonomy/${id}/answer`, body: { revision, decision } }
}

function routeWrite(base: string, op: Op<'setRoute'>): BergaHttpRequest {
  if (!Number.isSafeInteger(op.revision) || op.revision < 0) throw new Error('Invalid revision')
  const policy: unknown = op.policy

  if (policy !== null && (typeof policy !== 'object' || Array.isArray(policy)))
    throw new Error('Invalid policy')

  return {
    method: 'PUT',
    path: `${base}/bots/${segment(op.botId)}/route`,
    body: { revision: op.revision, policy: op.policy },
  }
}

type BriefWrite = Op<
  | 'dismiss'
  | 'opened'
  | 'preferences'
  | 'briefAnswer'
  | 'undoBriefRule'
  | 'noticeReply'
  | 'confirmNoticeReply'
>
const REPLY_TOKEN = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/iu

function toldIds(told: unknown): { told?: string[] } {
  if (told === undefined) return {}
  if (!Array.isArray(told) || told.length > 200) throw new Error('Invalid notices')

  return { told: told.map((id) => checked(id, NOTICE_ID)) }
}

/** The brief's writes: exactly one change each. */
function briefWrite(base: string, op: BriefWrite): BergaHttpRequest {
  const path = `${base}/brief`

  if (op.kind === 'preferences')
    return { method: 'PUT', path, body: { preferences: preferencesBody(op.preferences) } }
  const id = checked(op.id, NOTICE_ID)

  if (op.kind === 'noticeReply') {
    if (typeof op.text !== 'string' || op.text.length > 160) throw new Error('Invalid reply')
    const revision = checked(op.revision, /^[\da-f]{64}$/u)

    return { method: 'PUT', path, body: { noticeReply: { id, revision, text: op.text } } }
  }
  if (op.kind === 'confirmNoticeReply') {
    const token = checked(op.token, REPLY_TOKEN)

    if (typeof op.accept !== 'boolean') throw new Error('Invalid confirmation')

    return { method: 'PUT', path, body: { confirmNoticeReply: { id, token, accept: op.accept } } }
  }
  if (op.kind === 'undoBriefRule') return { method: 'PUT', path, body: { undoRule: id } }
  if (op.kind === 'briefAnswer') {
    const answer = BRIEF_ANSWERS.find((entry) => entry === op.answer)

    if (!answer) throw new Error('Invalid answer')

    return { method: 'PUT', path, body: { answer: { id, answer } } }
  }

  return {
    method: 'PUT',
    path,
    body: {
      ...(op.kind === 'dismiss' ? { dismissId: id } : { openedId: id }),
      ...toldIds(op.told),
    },
  }
}

function chatRequest(base: string, op: Op<'chat'>): BergaHttpRequest {
  const body = typeof op.locale === 'string' ? { locale: op.locale.slice(0, 35) } : {}

  return { method: 'POST', path: `${base}/chat`, body }
}

function pauseRequest(base: string, op: Op<'pause' | 'resume'>): BergaHttpRequest {
  if (!Number.isSafeInteger(op.expectedRevision) || op.expectedRevision < 0)
    throw new Error('Invalid revision')

  return {
    method: 'POST',
    path: `${base}/requests/${segment(op.id)}/${op.kind}`,
    body: { expectedRevision: op.expectedRevision },
  }
}

const requestAction = (base: string, id: string, action: string, body: object) =>
  ({ method: 'POST', path: `${base}/requests/${segment(id)}/${action}`, body }) as const

const HANDLERS: {
  [K in BergaOperation['kind']]: (base: string, op: Op<K>) => BergaHttpRequest
} = {
  correctionDestination: (base, op) => ({
    method: 'GET',
    path: `${base}/corrections/${segment(op.sessionId)}`,
  }),
  confirmCorrection: (base, op) => ({
    method: 'POST',
    path: `${base}/corrections/${segment(op.sessionId)}`,
    body: {
      messageId: checked(op.messageId, ID),
      originSessionId: checked(op.originSessionId, ID),
      excerpt: op.excerpt,
      ...(op.replaces ? { replaces: checked(op.replaces, /^[a-f0-9]{64}$/u) } : {}),
    },
  }),
  specialistView: (base, op) => ({
    method: 'GET',
    path: `${base}/specialist/${segment(op.sessionId)}?${new URLSearchParams({
      locale: checked(op.locale, /^[a-zA-Z0-9_-]{1,35}$/u),
    })}`,
  }),
  specialistAnswer: (base, op) => ({
    method: 'POST',
    path: `${base}/specialist/${segment(op.sessionId)}`,
    body: { ...op.choice, locale: checked(op.locale, /^[a-zA-Z0-9_-]{1,35}$/u) },
  }),
  capabilities: (base) => ({ method: 'GET', path: `${base}/capabilities` }),
  missedRequests: (base) => ({ method: 'GET', path: `${base}/missed-requests` }),
  changeMissedRequests: (base, op) => ({
    method: 'PATCH',
    path: `${base}/missed-requests`,
    body: op.change,
  }),
  brief: (base) => ({ method: 'GET', path: `${base}/brief` }),
  council: (base, op) => councilRequest(base, op.command),
  attention: (base) => ({ method: 'GET', path: `${base}/attention` }),
  routineReconnect: (base, op) => {
    const id = checked(op.id, /^[a-f0-9]{24}$/iu)
    const recoveryId = checked(op.recoveryId, /^[a-f0-9-]{36}$/iu)

    if (op.choice !== 'run' && op.choice !== 'wait') throw new Error('Invalid choice')

    return {
      method: 'POST',
      path: `${base}/routine-reconnect/${id}`,
      body: { recoveryId, choice: op.choice },
    }
  },
  chat: chatRequest,
  tower: towerRequest,
  readAdjustments: (base, op) => ({
    method: 'GET',
    path: `${base}/requests/${segment(op.id)}/adjustments`,
  }),
  confirmAdjustment: (base, op) => {
    if (!Number.isSafeInteger(op.index) || op.index < 0 || op.index > 5)
      throw new Error('Invalid step index')

    return {
      method: 'POST',
      path: `${base}/requests/${segment(op.id)}/adjustments`,
      body: { index: op.index, sessionId: checked(op.sessionId, ID) },
    }
  },
  pause: pauseRequest,
  resume: pauseRequest,
  startStep: (base, op) =>
    requestAction(base, op.id, 'start', { index: op.index, receipt: op.receipt }),
  stopStep: (base, op) => requestAction(base, op.id, 'steps/stop', { index: op.index }),
  stop: (base, op) => requestAction(base, op.id, 'stop', {}),
  answer: answerRequest,
  autonomy: autonomyRequest,
  dismiss: briefWrite,
  opened: briefWrite,
  preferences: briefWrite,
  briefAnswer: briefWrite,
  noticeReply: briefWrite,
  confirmNoticeReply: briefWrite,
  undoBriefRule: briefWrite,
  route: (base, op) => ({ method: 'GET', path: `${base}/bots/${segment(op.botId)}/route` }),
  setRoute: routeWrite,
  autopilotProposals: autopilotRequest,
  autopilotDiagnose: autopilotRequest,
  autopilotDismiss: autopilotRequest,
  autopilotSend: autopilotRequest,
  autopilotAudit: autopilotRequest,
  autopilotSettings: autopilotRequest,
  autopilotSetSettings: autopilotRequest,
  autopilotRules: autopilotRequest,
  autopilotSuggestRules: autopilotRequest,
  autopilotAnswerRule: autopilotRequest,
  autopilotReview: autopilotRequest,
  director: directorRequest,
  directorSetSettings: directorRequest,
  directorWake: directorRequest,
  directorReset: directorRequest,
  directorLog: directorRequest,
  directorLessons: directorRequest,
  directorAddLesson: directorRequest,
  directorEditLesson: directorRequest,
  directorRemoveLesson: directorRequest,
  history: historyRequest,
  alone: aloneRequest,
  setAlone: aloneRequest,
  action: aloneRequest,
  undoAction: aloneRequest,
  delegationGuide: delegationGuideRequest,
  setDelegationGuide: delegationGuideRequest,
}

/** Main's only way from an operation to an authenticated route; anything else throws. */
export function bergaRequest(teamId: string, op: BergaOperation): BergaHttpRequest {
  const base = `/teams/${segment(teamId)}/berga`
  // The renderer's value crosses IPC: it is checked, not trusted to match the type.
  const unchecked = op as BergaOperation | null | undefined

  if (!unchecked || !Object.hasOwn(HANDLERS, unchecked.kind))
    throw new Error('Invalid Berga request')
  const handler = HANDLERS[unchecked.kind] as (
    base: string,
    value: BergaOperation,
  ) => BergaHttpRequest

  return handler(base, unchecked)
}
