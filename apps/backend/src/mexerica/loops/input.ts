// The same limits and parsing apply when deciding about a card and when actually scheduling.
import { z } from 'zod'

import { config } from '@/config'

import {
  DEFAULT_MAX_CHECKS,
  MAX_CHECK,
  MAX_CHECKS,
  MAX_OUTCOME,
  MAX_REASON,
  planLoop,
} from './policy'

export const scheduleSchema = z
  .object({
    reason: z.string().min(1).max(MAX_REASON),
    check: z.string().min(1).max(MAX_CHECK),
    mergeUrl: z
      .string()
      .url()
      .max(500)
      .describe('Omit unless a linked PR URL is given for a merge notification.')
      .optional(),
    inMinutes: z.number().int().min(10).max(43_200).optional(),
    at: z
      .string()
      .max(40)
      .describe('Omit for relative times or default delay. Only for an explicit ISO timestamp.')
      .optional(),
    maxChecks: z.number().int().min(1).max(MAX_CHECKS).optional(),
    deadlineHours: z.number().int().min(1).max(720).optional(),
  })
  .strict()

export const reportSchema = z
  .object({
    loopId: z.string().min(1).max(40),
    report: z.string().min(1).max(4000),
  })
  .strict()

export const resolveSchema = z
  .object({
    loopId: z.string().min(1).max(40),
    outcome: z.enum(['done', 'gave_up', 'cancelled']).default('done'),
    note: z.string().max(MAX_OUTCOME).optional(),
  })
  .strict()

export function privateFollowUp(tool: string, input: Record<string, unknown>) {
  if (!config.mexericaLoops) return false
  if (tool === 'loop_list') return !Object.keys(input).length
  const parsed = scheduleSchema.safeParse(input)

  if (!parsed.success) return false
  const data = parsed.data

  if (data.at !== undefined && data.inMinutes !== undefined) return false
  try {
    const plan = planLoop(data, new Date())

    return plan.maxChecks <= DEFAULT_MAX_CHECKS && (data.deadlineHours ?? 0) <= 168
  } catch {
    return false
  }
}
