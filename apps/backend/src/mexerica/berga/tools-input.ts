// Input schemas for the Berga leader and specialist tools.
import { z } from 'zod'

import { config } from '@/config'

import { deliveryShape } from './delivery-link'
import { deadlineRef } from './deadline-reference'
import { validTimeZone } from './brief-policy'
import { untilShape } from './until/types'

export const noEdit = z.object({ label: z.string().max(200).optional() }).strict()
export const text = (max: number) => z.string().trim().min(1).max(max)
const step = z
  .object({
    botId: text(128),
    title: text(120),
    prompt: text(6000).describe('Minimum context required. Do not copy secrets or transcripts.'),
  })
  .strict()
const delegation = step.extend({
  ...(config.mexericaBergaDeliveryGroups ? { delivery: deliveryShape.optional() } : {}),
  projectDeadline: deadlineRef
    .optional()
    .describe(
      'Only when the owner asks you to use a confirmed two-draft check. Use the same projectId, decisionId and version from the live decision card on exactly two independent steps for the two draft authors. Do not include decision text in the prompt. The server supplies just the approved deadline.',
    ),
  model: text(500).optional(),
  runtimeId: text(256).optional(),
  effort: text(100).optional(),
  dependsOn: z
    .array(z.number().int().min(0).max(4))
    .max(5)
    .optional()
    .describe('Zero-based indices of earlier steps whose result is needed.'),
})

const plainRequest = noEdit.extend({ steps: z.array(delegation).min(1).max(6) })
const repeatingRequest = noEdit.extend({
  steps: z
    .array(
      delegation.extend({
        until: untilShape
          .optional()
          .describe(
            'Repeats this step until every check of an existing GitHub pull request passes. The server reads GitHub itself. All three limits are required: use the ones the owner gave, or ask.',
          ),
      }),
    )
    .min(1)
    .max(6),
})

/** `until` is offered only where the server has it on. */
export const request = (): typeof repeatingRequest =>
  config.mexericaBergaUntil
    ? repeatingRequest
    : (plainRequest as unknown as typeof repeatingRequest)
export const proposedBot = noEdit.extend({
  name: text(80),
  role: text(1500),
  avatar: text(80).optional(),
  summary: text(160).optional(),
})
export const consult = noEdit.extend(step.shape)
export const stop = noEdit.extend({ requestId: text(128) })

export const emailFollowUp = z
  .object({
    action: z.enum(['list', 'prepare']),
    mode: z.enum(['mine', 'reply', 'approval']).optional(),
    localTime: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u)
      .optional(),
    timeZone: z.string().max(80).refine(validTimeZone).optional(),
    reference: z
      .string()
      .regex(/^\d{1,16}$/u)
      .optional(),
  })
  .strict()
