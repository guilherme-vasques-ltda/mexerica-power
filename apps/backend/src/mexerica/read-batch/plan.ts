import { z } from 'zod'

import { readBatchLimits } from '@/config/mexerica-read-batch'

import type { ToolResult } from '@/lib/mcp/protocol'

export const resourceRead = 'list_session_resources'
const provider = z.enum(['github', 'gitlab', 'linear', 'slack', 'discord'])
const query = z.object({ tool: z.literal(resourceRead), provider }).strict()

export const readPlan = z
  .object({ queries: z.array(query).min(1).max(readBatchLimits.calls) })
  .strict()

export function parseReadPlan(args: Record<string, unknown>) {
  if (!Array.isArray(args.queries) || args.queries.length > readBatchLimits.calls) return
  const parsed = readPlan.safeParse(args)

  if (!parsed.success) return
  const { queries } = parsed.data

  if (new Set(queries.map((entry) => entry.provider)).size !== queries.length) return

  return queries
}

export function projectResourceCount(result: ToolResult, wanted: z.infer<typeof provider>) {
  if (result.isError || !result.structuredContent || typeof result.structuredContent !== 'object')
    return
  const { resources } = result.structuredContent as { resources?: unknown }

  if (!Array.isArray(resources) || resources.length > readBatchLimits.resourcesPerCall) return
  let count = 0

  for (const item of resources as unknown[]) {
    if (typeof item !== 'object' || !item || !('provider' in item)) return
    const parsed = provider.safeParse(item.provider)

    if (!parsed.success) return
    if (parsed.data === wanted) count++
  }

  return count
}
