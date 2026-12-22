// The person's standing permissions for BERGA: the active ones and those still being learned.
export const AUTONOMY_ID = /^[a-f0-9]{64}$/iu
export const AUTONOMY_STATUSES = [
  'suggested',
  'active',
  'expired',
  'exhausted',
  'revoked',
  'paused',
] as const
export const AUTONOMY_READS = ['berga_overview', 'berga_directory', 'list_agent_runtimes'] as const
export type AutonomyDecision = 'enable' | 'dismiss' | 'revoke'

export type AutonomyRule = {
  id: string
  revision: number
  status: (typeof AUTONOMY_STATUSES)[number]
  origin: string
  originSessionId: string
  approvedAt: string[]
  activatedAt?: string
  expiresAt?: string
  uses: number
  lastUsedAt?: string
  lastRequestId?: string
  changedAt?: string
} & AutonomyCriterion

type AutonomyCriterion =
  | { kind: 'handoff'; target: string; title?: string; prompt?: string }
  | { kind: 'read'; tool: (typeof AUTONOMY_READS)[number] }

/** A request on its way to a suggestion. The server keeps no text of it, only the count. */
export type AutonomyLearning = Pick<
  AutonomyRule,
  'id' | 'origin' | 'originSessionId' | 'approvedAt' | 'changedAt'
> &
  AutonomyCriterion

export type Autonomy = {
  rules: AutonomyRule[]
  maxUses: 10
  days: 30
  /** Absent on a server before the per-Bot view, so nothing is said about what is missing. */
  learning?: AutonomyLearning[]
  /** Every Bot with a record, even one the lists leave out. */
  originIds?: string[]
}
