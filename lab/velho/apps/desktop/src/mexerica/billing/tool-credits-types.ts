// Types and pure helpers for Workspace Tool Credits (MEP-834).

export type ToolUsageBreakdownRow = {
  service: string
  requests: number
  seconds: number
  characters: number
}

export type TeamToolCredits =
  | {
      enabled: false
      hasRecallByok: boolean
      usageByTool: ToolUsageBreakdownRow[]
    }
  | {
      enabled: true
      billingUrl: string
      hasRecallByok: boolean
      balanceCredits: number | null
      balanceLabel: string | null
      currency: string | null
      balanceUnavailable: boolean
      usageByTool: ToolUsageBreakdownRow[]
    }

export const toolCreditsQueryKey = (teamId: string) => ['team-tool-credits', teamId] as const

/** True when an API error indicates HTTP 402 / `insufficient_tool_credits`. */
export function isInsufficientToolCreditsError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const rec = error as { code?: unknown; status?: unknown; message?: unknown }

  if (rec.code === 'insufficient_tool_credits' || rec.status === 402) return true
  if (typeof rec.message === 'string' && rec.message.includes('insufficient_tool_credits'))
    return true

  return false
}

export function formatToolUsageMetric(row: ToolUsageBreakdownRow): string {
  if (row.seconds > 0) {
    const mins = Math.max(1, Math.round(row.seconds / 60))

    return `${String(mins)} min`
  }
  if (row.characters > 0) return `${row.characters.toLocaleString()} chars`

  return String(row.requests)
}
