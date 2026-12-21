export type McpCallRow = {
  id: string
  serverKind: 'external' | 'native'
  serverId: string
  serverLabel: string | null
  toolName: string
  sessionId: string
  startedAt: string
  status: 'ok' | 'tool-error' | 'failed'
  durationMs?: number
  errorClass?: string
  argCount?: number
  argBytes?: number
  resultCount?: number
  resultBytes?: number
}

export type McpCallsPage = { calls: McpCallRow[]; nextCursor: string | null }
export type McpCallsSummary = { total: number; failed: number; avgDurationMs: number | null }
export type McpCallsParams = {
  serverId?: string
  failuresOnly?: boolean
  since?: string
  afterId?: string
  limit?: number
}
export type McpCallsIpcResponse<T> =
  { ok: true; value: T } | { ok: false; status: number; message: string }

export type McpCallAuditWindowApi = {
  mexericaMcpCalls(
    teamId: string,
    params: McpCallsParams,
  ): Promise<McpCallsIpcResponse<McpCallsPage>>
  mexericaMcpCallsAvailable(): Promise<boolean>
  mexericaMcpCallsSummary(
    teamId: string,
    since?: string,
  ): Promise<McpCallsIpcResponse<McpCallsSummary>>
}

/** The server announces the audit as `mcpCallAudit: 1` when it is on; anything else hides the tab. */
export const serverOffersMcpCallAudit = (value: unknown) => value === 1

export const EXTERNAL_TOOL_NAME = 'external'

const SEGMENT = /^[\w.:-]{1,128}$/u

export function mcpCallsPath(teamId: string, params: McpCallsParams): string {
  if (typeof teamId !== 'string' || !SEGMENT.test(teamId)) throw new Error('Invalid team id')
  const query = new URLSearchParams({ teamId })

  if (params.serverId) {
    if (!SEGMENT.test(params.serverId)) throw new Error('Invalid server id')
    query.set('serverId', params.serverId)
  }
  if (params.failuresOnly) query.set('failuresOnly', 'true')
  if (params.since) query.set('since', params.since)
  if (params.afterId) {
    if (!SEGMENT.test(params.afterId)) throw new Error('Invalid cursor')
    query.set('afterId', params.afterId)
  }
  if (params.limit !== undefined)
    query.set('limit', String(Math.max(1, Math.min(100, Math.trunc(params.limit)))))

  return `/mexerica-mcp-calls/calls?${query.toString()}`
}

export function mcpCallsSummaryPath(teamId: string, since?: string): string {
  if (typeof teamId !== 'string' || !SEGMENT.test(teamId)) throw new Error('Invalid team id')
  const query = new URLSearchParams({ teamId })

  if (since) query.set('since', since)

  return `/mexerica-mcp-calls/summary?${query.toString()}`
}

/** A readable tool name: the server prefix and separators go, so no raw `mcp__` name reaches the screen. */
export function readableToolName(raw: string): string {
  const tool = raw.replace(/^mcp__[^_]+(?:_[^_]+)*?__/u, '').replace(/^(nuphos|mexerica)[_-]/iu, '')
  const words = tool
    .replace(/([a-z0-9])([A-Z])/gu, '$1 $2')
    .replace(/[_\-.:]+/gu, ' ')
    .trim()

  return words ? words.charAt(0).toUpperCase() + words.slice(1) : raw
}
