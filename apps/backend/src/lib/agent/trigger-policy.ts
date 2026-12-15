import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { TRIGGER_OVERLAP_POLICIES } from './trigger-db-types'

export const triggerPolicySchema = z.object({
  overlapPolicy: z.enum(TRIGGER_OVERLAP_POLICIES).optional(),
  readOnly: z.boolean().optional(),
})

export type TriggerPolicy = z.infer<typeof triggerPolicySchema>

export function parseTriggerPolicy(input: unknown): TriggerPolicy {
  const result = triggerPolicySchema.safeParse(input)

  if (!result.success)
    throw new AppError(
      400,
      'invalid_request',
      'overlapPolicy must be queue or skip and readOnly must be a boolean',
    )

  return result.data
}

export function triggerExecutionPolicy(trigger: TriggerPolicy): Required<TriggerPolicy> {
  return { overlapPolicy: trigger.overlapPolicy ?? 'queue', readOnly: trigger.readOnly === true }
}

export function triggerPolicyChanges(trigger: TriggerPolicy, patch: TriggerPolicy): TriggerPolicy {
  const current = triggerExecutionPolicy(trigger)
  const { overlapPolicy, readOnly } = parseTriggerPolicy(patch)

  return {
    ...(overlapPolicy !== undefined && overlapPolicy !== current.overlapPolicy
      ? { overlapPolicy }
      : {}),
    ...(readOnly !== undefined && readOnly !== current.readOnly ? { readOnly } : {}),
  }
}
