// A deadline is a civil date in the time zone confirmed when it was set.
import { z } from 'zod'

import type { ProjectDoc, ProjectRule, UpdateProject } from './schema'

function calendarDay(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone,
    calendar: 'iso8601',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(at)
  const part = (type: string) => parts.find((item) => item.type === type)?.value

  return `${part('year')?.padStart(4, '0')}-${part('month')}-${part('day')}`
}

export const ruleExpirySchema = z
  .object({
    date: z.iso.date().refine((date) => date >= '0001-01-01'),
    timeZone: z
      .string()
      .max(80)
      .regex(/^[A-Za-z][A-Za-z0-9_+/-]*$/u)
      .refine((zone) => {
        try {
          return Boolean(
            new Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions().timeZone,
          )
        } catch {
          return false
        }
      }),
  })
  .strict()

export type RuleExpiry = z.infer<typeof ruleExpirySchema>

export function ruleState(rule: ProjectRule, now: Date) {
  if (!rule.active) return 'draft'
  if (!rule.expiry) return 'active'
  try {
    return rule.expiry.date >= calendarDay(now, rule.expiry.timeZone) ? 'active' : 'expired'
  } catch {
    return 'expired'
  }
}

export function eligibleRules(project: ProjectDoc, now = new Date()) {
  return project.visibility === 'private'
    ? (project.rules ?? []).filter((rule) => ruleState(rule, now) === 'active')
    : []
}

export function ruleRevision(rule: ProjectRule) {
  return rule.revision ?? 0
}

export function keepRules(input: NonNullable<UpdateProject['rules']>, current: ProjectDoc) {
  const previous = new Map(current.rules?.map((rule) => [rule.id, rule]))

  return input.map(({ id, text, active, expiry }): ProjectRule => {
    const old = previous.get(id)
    const kept = expiry === undefined ? old?.expiry : expiry
    const sameExpiry = kept?.date === old?.expiry?.date && kept?.timeZone === old?.expiry?.timeZone

    if (old && old.text === text && old.active === active && sameExpiry) return old

    return { id, text, active, ...(kept ? { expiry: kept } : {}), revision: current.revision + 1 }
  })
}
