// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import type { ApiOperation } from './registry'

export const feedbackRequestSchema = z.object({
  type: z.enum(['bug', 'feature']).describe('`bug` for a defect, `feature` for a request.'),
  title: z.string().trim().min(5).max(200).describe('One-line summary.'),
  description: z
    .string()
    .trim()
    .min(20)
    .max(20_000)
    .describe(
      'What happened or what is wanted: steps, expected vs actual behavior, error output. ' +
        'Never include secrets, tokens, or private data.',
    ),
  source: z
    .string()
    .trim()
    .max(100)
    .optional()
    .describe('Optional reporter identifier, e.g. the agent or client name and version.'),
})

const feedbackResponseSchema = z.object({
  id: z.string().describe('Id of the recorded report.'),
})

export const feedbackApiOperations = [
  {
    operationId: 'feedback.create',
    method: 'post',
    path: '/feedback',
    tags: ['Feedback'],
    summary: 'Report a Mexerica bug or request a feature',
    description:
      'Requires a person signed in to the Mexerica app; tokens of agents, CLIs and conversations are refused. ' +
      'A person who hits a problem using Mexerica, or misses a capability, can file it here. Reports are stored for triage. Deployments may notify a webhook with the saved report ID. ' +
      'Rate limited per client; 429 means retry later.',
    auth: 'bearer',
    requestSchema: feedbackRequestSchema,
    responseSchema: feedbackResponseSchema,
  },
] as const satisfies readonly ApiOperation[]
