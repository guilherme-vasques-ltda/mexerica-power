// Workflows (MEP-1389): the parameters and bodies the workflow routes accept.
import { z } from 'zod'

import { zv } from '@/lib/validate'
import { PROJECT_ID } from '@/mexerica/projects/schema'

import { confirmationReference, MAX_CONFIRMATION_LINK } from './confirmation/model'
import {
  MAX_ATTEMPTS_PER_STAGE,
  MAX_CONCURRENT_RUNS,
  MAX_INPUT,
  MAX_NAME,
  MAX_SESSION,
  MAX_STAGES,
  MAX_TOKENS_PER_RUN,
  RECOVER_CHOICES,
} from './policy'
import { MAX_GUIDANCE } from './recover'

const WORKFLOW_ID = /^[a-f0-9]{24}$/iu

export const project = zv('param', z.object({ projectId: z.string().regex(PROJECT_ID) }))
export const workflow = zv(
  'param',
  z.object({ projectId: z.string().regex(PROJECT_ID), workflowId: z.string().regex(WORKFLOW_ID) }),
)
export const run = zv(
  'param',
  z.object({ projectId: z.string().regex(PROJECT_ID), runId: z.string().regex(WORKFLOW_ID) }),
)

export const createBody = zv(
  'json',
  z
    .object({
      name: z.string().trim().min(1).max(MAX_NAME),
      sessionId: z.string().trim().min(1).max(MAX_SESSION),
      stages: z.array(z.unknown()).min(1).max(MAX_STAGES),
      maxConcurrentRuns: z.number().int().min(1).max(MAX_CONCURRENT_RUNS).optional(),
      maxAttemptsPerStage: z.number().int().min(1).max(MAX_ATTEMPTS_PER_STAGE).optional(),
      maxTokensPerRun: z.number().int().min(1).max(MAX_TOKENS_PER_RUN).optional(),
      enabled: z.boolean().optional(),
    })
    .strict(),
)
export const patchBody = zv(
  'json',
  z.union([
    z
      .object({
        enabled: z.boolean(),
        expectedRevision: z.number().int().positive().optional(),
      })
      .strict(),
    z
      .object({
        revision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
        name: z.string().trim().min(1).max(MAX_NAME),
        stages: z.array(z.unknown()).min(1).max(MAX_STAGES),
      })
      .strict(),
  ]),
)
export const startBody = zv(
  'json',
  z
    .object({
      expectedRevision: z.number().int().positive().optional(),
      input: z.string().max(MAX_INPUT).optional(),
      confirmationRequest: confirmationReference.optional(),
      confirmationLink: z.string().max(MAX_CONFIRMATION_LINK).optional(),
      automationId: z.string().regex(WORKFLOW_ID).optional(),
      automationRevision: z.number().int().nonnegative().optional(),
    })
    .strict(),
)
export const decideBody = zv(
  'json',
  z
    .object({
      decision: z.enum(['approve', 'reject', 'cancel', 'undo', 'keep']),
      version: z.number().int().min(0).optional(),
    })
    .strict(),
)
const recoveryDetails = {
  version: z.number().int().min(0),
  guidance: z.string().trim().max(MAX_GUIDANCE).optional(),
}
const handoffSession = z.string().trim().min(1).max(MAX_SESSION)

export const handoffPreviewBody = zv(
  'json',
  z.object({ ...recoveryDetails, sessionId: handoffSession }).strict(),
)
export const recoverBody = zv(
  'json',
  z
    .object({
      choice: z.enum(RECOVER_CHOICES),
      ...recoveryDetails,
      sessionId: handoffSession.optional(),
      checked: z.literal(true).optional(),
    })
    .strict()
    .refine(
      ({ choice, guidance }) =>
        guidance === undefined || choice === 'retry' || choice === 'handoff',
      'guidance',
    )
    .refine(({ choice, sessionId }) => (sessionId !== undefined) === (choice === 'handoff'), {
      message: 'sessionId',
    })
    .refine(
      ({ choice, checked }) => !checked || choice === 'retry' || choice === 'handoff',
      'checked',
    ),
)
