import { planSchema } from './core-schemas'
import { listPlansQuerySchema, listPlansResponseSchema, planIdPathSchema } from './update-schemas'

import type { ApiOperation } from '../registry'

export const planListOperation = {
  operationId: 'plans.list',
  method: 'get',
  path: '/agent/plans',
  tags: ['Plans'],
  summary: 'List plans',
  description: 'List recent plans visible to the current team or current user.',
  auth: 'bearer',
  querySchema: listPlansQuerySchema,
  responseSchema: listPlansResponseSchema,
} satisfies ApiOperation

export const planGetOperation = {
  operationId: 'plans.get',
  method: 'get',
  path: '/agent/plans/{planId}',
  tags: ['Plans'],
  summary: 'Get a plan',
  description: 'Fetch one plan by public plan id, scoped to the current team or user.',
  auth: 'bearer',
  pathSchema: planIdPathSchema,
  responseSchema: planSchema,
} satisfies ApiOperation

export const planApiOperations = [
  planListOperation,
  planGetOperation,
] as const satisfies readonly ApiOperation[]
