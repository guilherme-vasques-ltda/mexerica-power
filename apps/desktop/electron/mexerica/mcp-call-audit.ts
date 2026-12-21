import { mcpCallsPath, mcpCallsSummaryPath } from '../../shared/mexerica/mcp-call-audit.ts'
import { agentAccount, AtlasHttpError, callJson } from '../agent/http.ts'

import type {
  McpCallsIpcResponse,
  McpCallsPage,
  McpCallsParams,
  McpCallsSummary,
} from '../../shared/mexerica/mcp-call-audit.ts'

export type McpCallAuditDeps = {
  getAccount?: typeof agentAccount
  callApi?: typeof callJson<unknown>
}

async function read<T>(
  path: () => string,
  deps?: McpCallAuditDeps,
): Promise<McpCallsIpcResponse<T>> {
  try {
    const target = path()
    const account = await (deps?.getAccount ?? agentAccount)()
    const value = await (deps?.callApi ?? callJson<unknown>)(
      'GET',
      target,
      undefined,
      15_000,
      account,
    )

    return { ok: true, value: value as T }
  } catch (error) {
    if (error instanceof AtlasHttpError)
      return { ok: false, status: error.status, message: error.message }

    return { ok: false, status: 0, message: 'MCP calls unavailable' }
  }
}

export const runMcpCalls = (teamId: string, params: McpCallsParams, deps?: McpCallAuditDeps) =>
  read<McpCallsPage>(() => mcpCallsPath(teamId, params ?? {}), deps)

export const runMcpCallsSummary = (teamId: string, since?: string, deps?: McpCallAuditDeps) =>
  read<McpCallsSummary>(() => mcpCallsSummaryPath(teamId, since), deps)

export const mcpCallAuditChannels = {
  'mexerica:mcpCalls': (_e: unknown, teamId: string, params: McpCallsParams) =>
    runMcpCalls(teamId, params),
  'mexerica:mcpCallsSummary': (_e: unknown, teamId: string, since?: string) =>
    runMcpCallsSummary(teamId, since),
}
