import { isRecordId } from './profiles'

import { readGestaoAudit } from './audit-read'

import type { GestaoAuditFilter } from './audit-read'
import type { Operation } from './operations'

const MACHINE_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const BAD = (code: string) => ({ status: 400 as const, body: { error: { code } } })

function date(value: unknown): Date | undefined | null {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z)?$/.test(value)) return null
  const at = new Date(value)

  return Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== value.slice(0, 10)
    ? null
    : at
}

const text = (value: unknown) =>
  value === undefined
    ? undefined
    : typeof value === 'string' && value.length <= 80
      ? value
      : null

export function auditReadOperation(audit: typeof readGestaoAudit = readGestaoAudit): Operation {
  return {
    action: 'audit.read',
    capability: 'audit.read',
    run: async ({ body }) => {
      const limit = body.limit ?? 50
      const from = date(body.from)
      const to = date(body.to)
      const operatorId = text(body.operatorId)
      const action = text(body.action)
      const machineId =
        body.machineId === undefined
          ? undefined
          : typeof body.machineId === 'string' && MACHINE_ID.test(body.machineId)
            ? body.machineId
            : null
      const outcome =
        body.outcome === undefined
          ? undefined
          : typeof body.outcome === 'string' &&
              ['allowed', 'refused', 'failed'].includes(body.outcome)
            ? (body.outcome as NonNullable<GestaoAuditFilter['outcome']>)
            : null
      const kinds = ['account', 'team', 'operator', 'machine', 'ticket'] as const
      const kind = kinds.find((k) => k === body.targetKind)
      const target =
        body.targetKind === undefined && body.targetId === undefined
          ? undefined
          : kind && isRecordId(body.targetId)
            ? { kind, id: body.targetId }
            : null
      const before =
        body.before === undefined ? undefined : isRecordId(body.before) ? body.before : null

      if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 100)
        return BAD('invalid_limit')
      if ([from, to, operatorId, action, machineId, outcome, target, before].includes(null))
        return BAD('invalid_filter')
      if (from && to && from >= to) return BAD('invalid_filter')
      if (machineId && target && (target.kind !== 'machine' || target.id !== machineId))
        return BAD('invalid_filter')

      return {
        body: await audit({
          filter: {
            operatorId: operatorId ?? undefined,
            action: action ?? undefined,
            outcome: outcome ?? undefined,
            target: target ?? undefined,
            machineId: machineId ?? undefined,
            from: from ?? undefined,
            to: to ?? undefined,
          },
          limit,
          before: before ?? undefined,
        }),
      }
    },
  }
}
