import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { normalize } from '@/mexerica/notebooks/store'

import { PROJECT_ID } from './schema'

const text = (max: number) => z.string().trim().min(1).max(max)
const key = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/u)
const revision = z.number().int().positive().safe()

export const dateSchema = z.string().date()
export const deadlineSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('date'), date: dateSchema }).strict(),
  z
    .object({
      kind: z.literal('instant'),
      instant: z.string().datetime({ offset: true }),
      timeZone: text(80).refine((value) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: value })

          return true
        } catch {
          return false
        }
      }),
    })
    .strict(),
])

const condition = z
  .discriminatedUnion('kind', [
    z.object({ key, label: text(48), kind: z.literal('text'), value: text(180) }).strict(),
    z
      .object({
        key: z.literal('deadline'),
        label: text(48),
        kind: z.literal('deadline'),
        value: deadlineSchema,
      })
      .strict(),
  ])
  .refine((value) => value.kind === 'deadline' || value.key !== 'deadline')

const operation = z.discriminatedUnion('action', [
  z.object({ action: z.literal('set'), condition }).strict(),
  z.object({ action: z.literal('keep'), key }).strict(),
  z.object({ action: z.literal('remove'), key }).strict(),
])
const common = {
  decisionId: z.string().regex(PROJECT_ID).optional(),
  subject: text(100),
  reason: text(300),
}
const changes = z
  .array(operation)
  .max(16)
  .refine(
    (values) => new Set(values.map(operationKey)).size === values.length,
    'Each condition can be edited only once',
  )

export const decisionProposal = z.discriminatedUnion('action', [
  z
    .object({
      ...common,
      action: z.literal('edit'),
      summary: text(500).optional(),
      removeSummary: z.literal(true).optional(),
      responsible: z
        .union([
          z.object({ action: z.literal('set'), value: text(100) }).strict(),
          z.object({ action: z.enum(['keep', 'remove']) }).strict(),
        ])
        .optional(),
      conditions: changes.default([]),
    })
    .strict(),
  z
    .object({
      ...common,
      decisionId: z.string().regex(PROJECT_ID),
      action: z.literal('restore'),
      restoreVersion: revision,
    })
    .strict(),
])

export type Deadline = z.infer<typeof deadlineSchema>
type Condition = z.infer<typeof condition>
type Operation = z.infer<typeof operation>
export type DecisionProposal = z.infer<typeof decisionProposal>

export type Decision = {
  subject: string
  summary?: string
  responsible?: string
  conditions: Condition[]
  legacyText?: string
}

export type DecisionSnapshot = {
  version: number
  text: string
  decision?: Decision
  reason?: string
  authorId: string
  changedAt: Date
  restoredFrom?: number
}

export const subjectKey = (subject: string) =>
  normalize(subject)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

export function operationKey(operation: Operation) {
  return operation.action === 'set' ? operation.condition.key : operation.key
}

export function applyDecision(
  proposal: Extract<DecisionProposal, { action: 'edit' }>,
  before?: Decision,
  legacyText?: string,
) {
  const conditions = new Map(before?.conditions.map((field) => [field.key, field]))
  const omitted = new Set(conditions.keys())
  const labels = new Map(before?.conditions.map((field) => [subjectKey(field.label), field.key]))
  const touched = new Set<string>()

  for (const operation of proposal.conditions) {
    const requested = operationKey(operation)
    const label = operation.action === 'set' ? subjectKey(operation.condition.label) : undefined
    const known = label ? labels.get(label) : undefined
    const key =
      conditions.has(requested) || requested === 'deadline' ? requested : (known ?? requested)

    if (touched.has(key) || (known && known !== key))
      throw new AppError(400, 'invalid_request', 'Each condition can be edited only once')
    touched.add(key)
    omitted.delete(key)
    if (operation.action === 'set') {
      const old = conditions.get(key)

      if (old?.kind === 'deadline' && operation.condition.kind !== 'deadline')
        throw new AppError(400, 'invalid_request', 'The deadline needs a date')
      if (old) labels.delete(subjectKey(old.label))
      if (label) labels.set(label, key)
      const field = operation.condition

      conditions.set(key, field.kind === 'deadline' ? field : { ...field, key })
    }
    if (operation.action === 'remove') conditions.delete(key)
  }
  if (conditions.size > 16)
    throw new AppError(400, 'invalid_request', 'A decision can have up to 16 conditions')
  const { subject, responsible, summary } = proposal

  if (summary && proposal.removeSummary)
    throw new AppError(400, 'invalid_request', 'Choose whether to update or remove the summary')
  const nextResponsible =
    responsible?.action === 'set'
      ? responsible.value
      : responsible?.action === 'remove'
        ? undefined
        : before?.responsible
  const nextSummary = proposal.removeSummary
    ? undefined
    : (summary ?? before?.summary ?? before?.legacyText ?? legacyText)

  return {
    next: {
      subject,
      ...(nextSummary ? { summary: nextSummary } : {}),
      ...(nextResponsible ? { responsible: nextResponsible } : {}),
      conditions: [...conditions.values()],
    },
    omitted: [...omitted],
  }
}

export function conditionValue(field: Condition) {
  if (field.kind === 'text') return field.value
  const value = field.value

  return value.kind === 'date' ? value.date : `${value.instant} (${value.timeZone})`
}

export function renderDecision(value: Decision) {
  if (value.legacyText !== undefined) return value.legacyText

  return [
    value.subject,
    value.summary,
    value.responsible,
    ...value.conditions.map((field) => `${field.label}: ${conditionValue(field)}`),
  ]
    .filter(Boolean)
    .join('\n')
}

export function sameDecision(left: Decision | undefined, right: Decision) {
  const sorted = (value: Decision) =>
    JSON.stringify([
      value.subject,
      value.summary,
      value.responsible,
      value.legacyText,
      [...value.conditions]
        .sort((a, b) => a.key.localeCompare(b.key))
        .map((field) => [field.key, field.label, field.kind, conditionValue(field)]),
    ])

  return Boolean(left && sorted(left) === sorted(right))
}
