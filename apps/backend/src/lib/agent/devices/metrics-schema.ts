// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { sessionMemorySchema } from '@/mexerica/machine-memory/limit'

const capacity = z.object({
  used: z.number().finite().nonnegative(),
  total: z.number().finite().positive(),
})

export const boxMetricsSchema = z.object({
  sampledAt: z.string().datetime(),
  cpuPercent: z.number().finite().min(0).max(100),
  memory: capacity,
  disk: capacity,
  oomKilledAt: z.string().datetime().optional(),
  /** Mexerica (MEP-997): what uses the most RAM on the machine, from its own processes. */
  sessions: sessionMemorySchema.optional().catch(undefined),
})
export type BoxMetrics = z.infer<typeof boxMetricsSchema>
