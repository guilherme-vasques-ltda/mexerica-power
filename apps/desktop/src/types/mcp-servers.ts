import type { ToolRisk } from '../mexerica/outside-signals/tool-risk'

export type MintlifySearchState = 'ready' | 'header' | 'address' | 'off'

export type TeamMcpServer = {
  id: string
  name: string
  url: string
  headers: string[]
  /** Only at Mintlify's address: ready, or what keeps Bots from searching. */
  mintlifySearch?: MintlifySearchState
  createdAt: string
  updatedAt: string
}

export type McpServerHeaderInput = {
  name: string
  /** Omit to keep the stored encrypted value when editing. */
  value?: string
}

export type McpServerInput = {
  name: string
  url: string
  headers: McpServerHeaderInput[]
}

export type McpServerProbeInput = {
  url: string
  headers: McpServerHeaderInput[]
  /** Existing server ID when probing during edit, so unchanged saved headers can be reused. */
  serverId?: string
}

export type McpServerProbeTool = {
  name: string
  description?: string
  /** Mexerica: why the tool deserves attention, when the server noticed something. */
  risk?: ToolRisk
}

export type McpServerProbeStatus =
  'ok' | 'unreachable' | 'auth_error' | 'protocol_error' | 'timeout' | 'blocked'

export type McpServerProbeErrorCode =
  | 'url_blocked'
  | 'dns_blocked'
  | 'dns_unresolved'
  | 'redirect_blocked'
  | 'auth_unauthorized'
  | 'auth_forbidden'
  | 'legacy_sse_unsupported'
  | 'http_error'
  | 'timeout'
  | 'unsupported_protocol'
  | 'response_too_large'
  | 'invalid_protocol'
  | 'connection_failed'

export type McpServerProbeResult =
  | {
      ok: true
      status: 'ok'
      latencyMs: number
      tools: McpServerProbeTool[]
      /** Total number of tools when pagination finished; omitted when `partial` is true. */
      toolCount?: number
      /** True when pagination stopped before the last page (size budget reached). */
      partial?: boolean
      /** True when the returned `tools` array was capped for display. */
      truncated?: boolean
    }
  | {
      ok: false
      status: Exclude<McpServerProbeStatus, 'ok'>
      errorCode?: McpServerProbeErrorCode
      latencyMs: number
      error: string
      httpStatus?: number
    }
