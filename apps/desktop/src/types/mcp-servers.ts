export type TeamMcpServer = {
  id: string
  name: string
  url: string
  headers: string[]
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
}

export type McpServerProbeStatus =
  'ok' | 'unreachable' | 'auth_error' | 'protocol_error' | 'timeout' | 'blocked'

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
      latencyMs: number
      error: string
      httpStatus?: number
    }
