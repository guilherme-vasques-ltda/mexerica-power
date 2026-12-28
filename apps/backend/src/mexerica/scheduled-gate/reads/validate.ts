// Mexerica (MEP-1574, slice 7): validation of a reads gate. Only the human owner can configure one,
// with explicit consent; every field has a schema, and nothing outside the closed list is accepted.
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { isAgentCaller } from '@/mexerica/trigger-guard'

import {
  READS_MAX_CATEGORY_LENGTH,
  READS_MAX_COUNT,
  READS_MAX_ID_LENGTH,
  READS_MAX_STEPS,
  READS_MAX_TIMEOUT_MS,
  READS_MIN_TIMEOUT_MS,
  TASK_STATUSES,
} from './types'

import type { ReadsGate } from './types'
import type { GateActor } from '../types'

const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    // eslint-disable-next-line no-control-regex -- control characters are refused on purpose
    .regex(/^[^\u0000-\u001f\u007f]+$/u)
const count = z.number().int().min(0).max(READS_MAX_COUNT)

const stepSchema = z.discriminatedUnion('op', [
  z
    .object({ op: z.literal('people_date'), label: text(80), personId: z.guid().optional() })
    .strict(),
  z
    .object({
      op: z.literal('conversation_new_messages'),
      sessionId: text(READS_MAX_ID_LENGTH),
      greaterThan: count.optional(),
    })
    .strict(),
  z
    .object({
      op: z.literal('notes_changed'),
      category: text(READS_MAX_CATEGORY_LENGTH).optional(),
      greaterThan: count.optional(),
    })
    .strict(),
  z
    .object({
      op: z.literal('task_status'),
      taskId: z.guid(),
      to: z.enum(TASK_STATUSES).optional(),
    })
    .strict(),
])

/** The gate's own fields, without the consent a human gives when saving it. */
export const readsGateBodySchema = z
  .object({
    steps: z.array(stepSchema).min(1).max(READS_MAX_STEPS),
    combine: z.enum(['any', 'all']).optional(),
    timeoutMs: z.number().int().min(READS_MIN_TIMEOUT_MS).max(READS_MAX_TIMEOUT_MS).optional(),
  })
  .strict()

const invalid = (message: string) => new AppError(400, 'invalid_scheduled_gate', message)

export type ReadsGateBody = z.infer<typeof readsGateBodySchema>

export function parseReadsGateBody(raw: Record<string, unknown>): ReadsGateBody {
  const { kind: _kind, ownerConsent: _consent, ...body } = raw
  const parsed = readsGateBodySchema.safeParse(body)

  if (!parsed.success) {
    throw invalid(
      `scheduledGate must have 1-${String(READS_MAX_STEPS)} steps from the closed list of reads, each with only its own fields`,
    )
  }

  return parsed.data
}

export function parseReadsGate(
  raw: Record<string, unknown>,
  actor: GateActor,
  ownerUserId: string,
  options: { readsGatesEnabled?: boolean } = {},
): ReadsGate {
  if (!(options.readsGatesEnabled ?? config.mexericaGateReads.enabled)) {
    throw new AppError(403, 'gate_reads_disabled', 'Checks by reads are turned off on this server')
  }
  const actorUserId = typeof actor === 'string' ? actor : actor.userId

  if (isAgentCaller(actor) || actorUserId !== ownerUserId || raw.ownerConsent !== true) {
    throw new AppError(
      403,
      'gate_owner_consent_required',
      'Only the human owner can configure a reads gate with explicit ownerConsent: true',
    )
  }
  const body = parseReadsGateBody(raw)

  if (body.steps.some((step) => step.op === 'people_date') && !config.mexericaGateReads.peopleDates)
    throw new AppError(403, 'gate_reads_disabled', 'People date checks are turned off')

  return {
    kind: 'reads',
    steps: body.steps,
    ...(body.combine ? { combine: body.combine } : {}),
    ...(body.timeoutMs !== undefined ? { timeoutMs: body.timeoutMs } : {}),
    ownerConsent: { approvedBy: ownerUserId, approvedAt: new Date() },
  }
}

/**
 * A body that only says `ownerConsent: false` on a saved reads gate takes the consent back: the gate
 * stays, now marked revoked, and reads nothing until its owner saves it again or removes it.
 */
export function revokeReadsConsent(raw: unknown, current: unknown): ReadsGate | null {
  const body = raw as { kind?: unknown; ownerConsent?: unknown } | null
  const gate = current as ReadsGate | undefined

  if (body?.kind !== 'reads' || body.ownerConsent !== false || gate?.kind !== 'reads') return null

  return {
    ...gate,
    ownerConsent: { ...gate.ownerConsent, revokedAt: gate.ownerConsent?.revokedAt ?? new Date() },
  }
}

/**
 * Only the human who holds a saved reads gate can take it away, take its consent back or replace it,
 * on a running Trigger and on a draft alike. A Bot, an agent token or another member is refused.
 */
export function assertReadsHolder(current: unknown, actor: GateActor, ownerUserId: string): void {
  const actorUserId = typeof actor === 'string' ? actor : actor.userId

  if ((current as ReadsGate | undefined)?.kind !== 'reads') return
  if (isAgentCaller(actor) || actorUserId !== ownerUserId)
    throw new AppError(
      403,
      'gate_owner_consent_required',
      'Only the human owner can change or remove a check by reads',
    )
}
