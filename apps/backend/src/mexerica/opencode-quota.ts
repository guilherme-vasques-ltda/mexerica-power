// Adapted from Tucano's `opencodeQuota` (src/core/engines/opencode-v2.ts, Apache-2.0). See NOTICE.
import { z } from 'zod'

import { clampPercent, unavailable } from '@/lib/claude-code-preview/runtime-quota-shape'

import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'
import type {
  RuntimeQuota,
  RuntimeQuotaWindow,
} from '@/lib/claude-code-preview/runtime-quota-shape'

// One OpenCode Go meter as OpenCode 2.x reports it: a percent used, whether Go
// refuses requests until it resets, and when that is (epoch ms, or a date).
const goMeter = z
  .object({
    percent: z.number(),
    limited: z.boolean().optional(),
    resetsAt: z.union([z.number(), z.string()]).nullable().optional(),
  })
  .nullable()
  .optional()

const openCodeUsageSchema = z
  .object({
    go: z.object({ rolling: goMeter, weekly: goMeter, monthly: goMeter }).passthrough(),
  })
  .passthrough()

const GO_WINDOWS = [
  ['rolling', '5-hour', 5],
  ['weekly', 'Weekly', 168],
  ['monthly', 'Monthly', 720],
] as const

function resetAt(value: number | string | null | undefined): string | null {
  if (value === null || value === undefined) return null
  const date = new Date(value)

  return Number.isFinite(date.getTime()) && date.getTime() > 0 ? date.toISOString() : null
}

/** The OpenCode Go allowance's windows. A limited one reads as used up whatever its
 *  percent says, because Go refuses requests until it resets. */
export function normalizeOpenCodeUsage(
  instance: RuntimeInstance,
  body: unknown,
  fetchedAt: string,
): RuntimeQuota {
  const parsed = openCodeUsageSchema.safeParse(body)

  if (!parsed.success) return unavailable(instance, fetchedAt, 'Unrecognized usage response')
  const windows: RuntimeQuotaWindow[] = []

  for (const [id, label, hours] of GO_WINDOWS) {
    const meter = parsed.data.go[id]

    if (!meter) continue
    windows.push({
      id,
      label,
      hours,
      usedPercent: meter.limited ? 100 : clampPercent(meter.percent),
      resetsAt: resetAt(meter.resetsAt),
    })
  }

  return {
    runtimeId: instance.id,
    provider: instance.provider,
    fetchedAt,
    available: windows.length > 0,
    ...(windows.length ? { plan: 'go' } : { reason: 'No usage windows reported' }),
    // A spent allowance does not stop the agent, which can run another provider's model: it
    // neither takes the agent offline nor names when it is back (usedUp).
    ...(windows.length ? { onCredits: true as const } : {}),
    windows,
  }
}
