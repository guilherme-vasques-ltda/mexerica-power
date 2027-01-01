// A project's own Bot and its rules (MEP-1974). Only main turns these into paths, and the renderer's
// value is checked, not trusted.
import type { ProjectHttpRequest } from '../../src/mexerica/projects/http-request.ts'

/** One rule of a project. Only a rule in force reaches its Bot and tasks; a draft never does. */
export type RuleExpiry = { date: string; timeZone: string }

export type ProjectRule = {
  id: string
  text: string
  active: boolean
  expiry?: RuleExpiry | null
  state?: 'active' | 'expired' | 'draft'
}

export type ProjectBot = {
  sessionId: string
  name: string
  avatar?: string
  avatarBackground?: string
}

export type HomeOperation =
  | { kind: 'openBot'; projectId: string; locale?: string }
  | { kind: 'makeDriveFolder'; projectId: string }
  | { kind: 'rulePreview'; projectId: string }
  | { kind: 'ruleReceipt'; projectId: string; sessionId: string }
  | { kind: 'saveRules'; projectId: string; expectedRevision: number; rules: ProjectRule[] }

export const RULE_LIMITS = { count: 30, text: 400 } as const

const SEGMENT = /^[\w.:-]{1,128}$/u
const UUID = /^[a-f0-9-]{36}$/u
const LOCALE = /^[A-Za-z0-9-]{2,35}$/u

function uuid(value: unknown): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new Error('Invalid id')

  return value
}

function rule(value: unknown): ProjectRule {
  const item = value as Partial<ProjectRule> | null
  const text = typeof item?.text === 'string' ? item.text.trim() : ''

  if (!text || text.length > RULE_LIMITS.text || typeof item?.active !== 'boolean')
    throw new Error('Invalid rule')

  const expiry = item.expiry

  if (
    expiry != null &&
    (typeof expiry.date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/u.test(expiry.date) ||
      typeof expiry.timeZone !== 'string' ||
      !/^[A-Za-z][A-Za-z0-9_+/-]{0,79}$/u.test(expiry.timeZone))
  )
    throw new Error('Invalid rule expiry')

  return {
    id: uuid(item.id),
    text,
    active: item.active,
    ...(expiry !== undefined
      ? { expiry: expiry && { date: expiry.date, timeZone: expiry.timeZone } }
      : {}),
  }
}

export const isHomeOperation = (op: { kind?: unknown } | null | undefined): op is HomeOperation =>
  op?.kind === 'openBot' ||
  op?.kind === 'makeDriveFolder' ||
  op?.kind === 'saveRules' ||
  op?.kind === 'rulePreview' ||
  op?.kind === 'ruleReceipt'

export function homeRequest(teamId: string, op: HomeOperation): ProjectHttpRequest {
  if (typeof teamId !== 'string' || !SEGMENT.test(teamId)) throw new Error('Invalid id')
  const project = `/teams/${encodeURIComponent(teamId)}/mexerica-projects/${uuid(op.projectId)}`

  if (op.kind === 'makeDriveFolder')
    return { method: 'POST', path: `${project}/drive-folder`, body: {} }
  if (op.kind === 'rulePreview') return { method: 'GET', path: `${project}/rule-receipt/preview` }
  if (op.kind === 'ruleReceipt') {
    if (typeof op.sessionId !== 'string' || !SEGMENT.test(op.sessionId))
      throw new Error('Invalid id')

    return {
      method: 'GET',
      path: `${project}/rule-receipt/included/${encodeURIComponent(op.sessionId)}`,
    }
  }
  if (op.kind === 'openBot') {
    if (op.locale !== undefined && (typeof op.locale !== 'string' || !LOCALE.test(op.locale)))
      throw new Error('Invalid locale')

    return { method: 'POST', path: `${project}/bot`, body: op.locale ? { locale: op.locale } : {} }
  }
  if (!Number.isSafeInteger(op.expectedRevision) || op.expectedRevision < 1)
    throw new Error('Invalid revision')
  if (!Array.isArray(op.rules) || op.rules.length > RULE_LIMITS.count)
    throw new Error('Invalid rules')

  return {
    method: 'PATCH',
    path: project,
    body: { expectedRevision: op.expectedRevision, rules: op.rules.map(rule) },
  }
}

/** The project's Bot as the server sent it, or null for anything else. */
export function parseProjectBot(value: unknown): ProjectBot | null {
  const bot = value as Partial<ProjectBot> | null

  if (typeof bot?.sessionId !== 'string' || !SEGMENT.test(bot.sessionId)) return null

  return {
    sessionId: bot.sessionId,
    name: typeof bot.name === 'string' ? bot.name : '',
    ...(typeof bot.avatar === 'string' ? { avatar: bot.avatar } : {}),
    ...(typeof bot.avatarBackground === 'string' ? { avatarBackground: bot.avatarBackground } : {}),
  }
}

/** The rules a server sent, keeping only well-formed ones; none from a server without rules. */
export function parseRules(value: unknown): ProjectRule[] {
  return (Array.isArray(value) ? value : []).flatMap((item: unknown) => {
    try {
      const parsed = rule(item)
      const state = (item as ProjectRule).state

      return [
        {
          ...parsed,
          ...(state === 'active' || state === 'draft' || state === 'expired' ? { state } : {}),
        },
      ]
    } catch {
      return []
    }
  })
}
