import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { requiredMethodShape } from '../bot-packages/required-method'

import { deadlineRef } from './deadline-reference'
import { LIMITS } from './dispatch-store'
import { untilShape } from './until/types'

const option = z.string().trim().min(1).max(200).optional()
const stepsShape = z
  .array(
    z
      .object({
        botId: z.string().trim().min(1).max(100),
        title: z.string().trim().min(1).max(LIMITS.title),
        prompt: z.string().trim().min(1).max(LIMITS.prompt),
        runtimeId: option,
        model: option,
        effort: option,
        dependsOn: z.array(z.number().int().min(0)).max(LIMITS.steps).optional(),
        until: untilShape.optional(),
        projectDeadline: deadlineRef.optional(),
        method: requiredMethodShape.optional(),
      })
      .strict(),
  )
  .min(1)
  .max(LIMITS.steps)

export function parseSteps(steps: unknown) {
  const parsed = stepsShape.safeParse(steps)

  if (!parsed.success)
    throw new AppError(
      400,
      'berga_steps_invalid',
      `Give 1 to ${String(LIMITS.steps)} steps, each with botId, a title up to ${String(LIMITS.title)} characters and a prompt up to ${String(LIMITS.prompt)}.`,
    )

  return parsed.data.map((step, index) => {
    const dependsOn = [...new Set(step.dependsOn ?? [])].sort((a, b) => a - b)

    // Only earlier steps, so the plan can never wait on itself.
    if (dependsOn.some((dep) => dep >= index))
      throw new AppError(
        400,
        'berga_steps_invalid',
        `Step ${String(index)} may depend only on earlier steps (indexes below ${String(index)}).`,
      )

    return { ...step, dependsOn }
  })
}
