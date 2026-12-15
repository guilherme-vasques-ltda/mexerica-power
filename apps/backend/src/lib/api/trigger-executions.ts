import { z } from 'zod'

import { TRIGGER_OVERLAP_POLICIES } from '@/lib/agent/trigger-db-types'

import type { ApiOperation } from './registry'

export const triggerExecutionStatuses = [
  'queued',
  'running',
  'completed',
  'failed',
  'skipped',
  'cancelled',
] as const
const cursorSchema = z
  .string()
  .regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z:[\da-f]{24}$/u)
  .refine((value) => !Number.isNaN(Date.parse(value.slice(0, 24))))

export const triggerExecutionQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: cursorSchema.optional(),
  status: z.enum(triggerExecutionStatuses).optional(),
})

const date = z.string().datetime()
const triggerExecutionPageSchema = z.object({
  executions: z.array(
    z.object({
      fireId: z.string(),
      kind: z.enum(['scheduled', 'webhook', 'event', 'manual']),
      status: z.enum(triggerExecutionStatuses),
      reason: z.literal('active_turn').optional(),
      receivedAt: date,
      startedAt: date.optional(),
      finishedAt: date.optional(),
      overlapPolicy: z.enum(TRIGGER_OVERLAP_POLICIES),
      readOnly: z.boolean(),
      deliveryCount: z.number().int().optional(),
      errorCode: z.string().optional(),
    }),
  ),
  nextCursor: z.string().nullable(),
})

export const triggerExecutionApiOperations = [
  {
    operationId: 'agent.triggerExecutions.list',
    method: 'get',
    path: '/agent/triggers/{triggerId}/executions',
    tags: ['Triggers'],
    summary: 'List trigger executions',
    description:
      'List recent executions of a readable Trigger, including deliberate overlap skips.',
    auth: 'bearer',
    pathSchema: z.object({ triggerId: z.string().regex(/^[a-f\d]{24}$/iu) }),
    querySchema: triggerExecutionQuerySchema.extend({ teamId: z.string().optional() }),
    responseSchema: triggerExecutionPageSchema,
  },
] as const satisfies readonly ApiOperation[]
