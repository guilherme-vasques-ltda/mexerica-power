import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { allowedActions, enforceDecision } from '../moderation/enforcement'
import { decideReport, listReports, moderationActions, readReport } from '../moderation/queue'

import type { Operation } from './operations'

export const MODERATION_READ = 'moderation.read'
export const MODERATION_DECIDE = 'moderation.decide'

export function managementOperationAllowed(key: string, operator: string | undefined) {
  const moderation = key.includes(' /v1/moderation/')

  return operator
    ? moderation || key === 'GET /v1/me' || key === 'POST /v1/session/logout'
    : !moderation
}

const id = z.string().regex(/^[a-f0-9]{24}$/u)
const list = z.strictObject({ before: id.optional() })
const read = z.strictObject({ id })
const change = z.strictObject({ id, action: z.enum(moderationActions), confirmed: z.literal(true) })

const invalid = { status: 400 as const, body: { error: { code: 'bad_request' } } }
const missing = { status: 404 as const, body: { error: { code: 'not_found' } } }

export function moderationOperations(): Record<string, Operation> {
  return {
    'POST /v1/moderation/list': {
      action: 'moderation.list',
      capability: MODERATION_READ,
      limit: 'read',
      async run({ now, body }) {
        const input = list.safeParse(body)

        return input.success ? { body: await listReports(now, input.data.before) } : invalid
      },
    },
    'POST /v1/moderation/read': {
      action: 'moderation.read',
      capability: MODERATION_READ,
      limit: 'read',
      recordFirst: true,
      target: (body) =>
        id.safeParse(body.id).success ? { kind: 'report', id: String(body.id) } : undefined,
      async run({ decision, now, body }) {
        const input = read.safeParse(body)

        if (!input.success) return invalid
        const report = await readReport(input.data.id, now)

        if (!report?.evidence) return missing
        const { target, reason, excerpt } = report.evidence

        return {
          body: {
            id: input.data.id,
            kind: target.kind,
            receivedAt: report.receivedAt,
            reason,
            ...(excerpt ? { excerpt } : {}),
            ...(target.kind === 'page' ? { url: target.url } : {}),
            actions: allowedActions(target, decision.operator.userId),
          },
        }
      },
    },
    'POST /v1/moderation/decide': {
      action: 'moderation.decide',
      capability: MODERATION_DECIDE,
      recordFirst: true,
      target: (body) =>
        id.safeParse(body.id).success ? { kind: 'report', id: String(body.id) } : undefined,
      async run({ decision, now, body }) {
        const input = change.safeParse(body)

        if (!input.success) return invalid
        const { id: reference, action } = input.data
        let done: boolean

        try {
          done = await decideReport(
            reference,
            { action, at: now, operator: decision.operator.id },
            (target) => enforceDecision(target, action, decision.operator.userId, now),
          )
        } catch (error) {
          if (error instanceof AppError && (error.status === 404 || error.status === 409))
            return { status: 400, body: { error: { code: 'moderation_target_changed' } } }
          throw error
        }

        return done ? { body: { done: true } } : missing
      },
    },
  }
}
