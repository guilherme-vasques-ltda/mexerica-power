// Input schemas for the Berga leader and specialist tools.
import { z } from 'zod'

import { packageKey, requiredMethodShape } from '../bot-packages/required-method'

import { validTimeZone } from './brief-policy'
import { deadlineRef } from './deadline-reference'
import { untilShape } from './until/types'

import { config } from '@/config'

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

const repeating = delegation.extend({
  until: untilShape
    .optional()
    .describe(
      'Repeats this step until every check of an existing GitHub pull request passes. The server reads GitHub itself. All three limits are required: use the ones the owner gave, or ask.',
    ),
})
const allSteps = repeating.extend({ method: requiredMethodShape.optional() })
const named = noEdit.extend({
  reviewBeforeSending: z
    .boolean()
    .optional()
    .describe(
      'Set true when the person asks to review the distribution first. Wait for their private approval card. Never send again without review.',
    ),
  title: text(60)
    .optional()
    .describe(
      'Short name for the whole request, in the owner’s language. Not the first step’s title.',
    ),
})
const all = named.extend({ steps: z.array(allSteps).min(1).max(6) })

export function request(): typeof all {
  const shape = config.mexericaBergaUntil ? repeating : delegation
  const offered = config.mexericaBergaRequiredMethod
    ? shape.extend({ method: requiredMethodShape.optional() })
    : shape

  return named.extend({ steps: z.array(offered).min(1).max(6) }) as unknown as typeof all
}

export const methodAction = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('inspect'),
      botId: text(128),
      skill: packageKey,
    })
    .strict(),
  z
    .object({
      action: z.literal('recheck'),
      requestId: text(128),
      step: z.number().int().min(0).max(5),
      receipt: z.uuid(),
      acceptRevision: z
        .number()
        .int()
        .positive()
        .optional()
        .describe(
          'Only when the owner explicitly agreed to the reported replacement version of the method.',
        ),
    })
    .strict(),
])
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
