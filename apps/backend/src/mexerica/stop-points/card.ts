// MEP-1782: names, on the question card, the owner's stop point it answers. The card and its answer
// stay the ones every question uses; the point is kept with the question so its history tells which.
import { z } from 'zod'

import { MAX_STOP_POINT_CHARS } from './points'

const stopPointField = z
  .string()
  .trim()
  .min(1)
  .max(MAX_STOP_POINT_CHARS)
  .describe(
    'Only when you stopped at one of the owner’s stop points from <nuphos_stop_points>: that point, copied exactly. Always with category `approval`.',
  )

/** request_user_decision with `stopPoint`; its strict schema keeps its own refinements. */
export function withStopPoint<T extends Record<string, unknown>>(tools: T): T {
  const request = tools.request_user_decision as { inputSchema?: unknown } | undefined
  const schema = request?.inputSchema

  if (!(schema instanceof z.ZodEffects)) return tools
  const inner: unknown = schema.innerType()

  if (!(inner instanceof z.ZodObject)) return tools
  const extended = new z.ZodEffects({
    ...schema._def,
    schema: inner.extend({ stopPoint: stopPointField.optional() }),
  })

  return { ...tools, request_user_decision: { ...request, inputSchema: extended } }
}

/** Only the owner answers an `approval`, and Berga never suggests its answer. */
export function stopPointProblem(input: Record<string, unknown>): string | null {
  return input.stopPoint !== undefined && input.category !== 'approval'
    ? '`stopPoint` belongs to category `approval`: only the owner answers it.'
    : null
}

/** Without the quotation marks the prompt shows around it, which a model may copy too. */
export function stopPointOf(input: Record<string, unknown>): { stopPoint?: string } {
  return typeof input.stopPoint === 'string'
    ? { stopPoint: input.stopPoint.replace(/^"(.+)"$/u, '$1') }
    : {}
}
