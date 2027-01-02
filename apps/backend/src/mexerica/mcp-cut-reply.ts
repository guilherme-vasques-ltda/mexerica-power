import { ok, toolResult } from '@/lib/mcp/protocol-rpc'

import { connectorDiagnostic } from './connector-diagnostics'
import { CUT_GUIDANCE } from './mcp-cut-copy'

import type { ToolResult } from '@/lib/mcp/protocol-rpc'

/** The app a cut answer came from. `connectionId` only when the app can be probed by it. */
export type CutApp = { appName: string; connectionId?: string }

/** The result a tool call ends with when its answer never arrived whole. */
export function cutCallReply(id: string | number, app: CutApp, locale: string) {
  return ok(id, cutCallResult(app, locale))
}

export function cutCallResult(app: CutApp, locale: string): ToolResult {
  const diagnosis = connectorDiagnostic({
    provider: 'mcp',
    ...app,
    locale,
    category: 'outcome_unknown',
    incomplete: true,
  })

  return {
    ...toolResult({ connectorDiagnostic: diagnosis, guidance: CUT_GUIDANCE }),
    isError: true,
  }
}

/** Whether a message is the answer to this call, not a request or a notice that shares the stream. */
export function answersCall(message: unknown, id: string | number): boolean {
  if (!message || typeof message !== 'object' || 'method' in message) return false

  return (message as { id?: unknown }).id === id && ('result' in message || 'error' in message)
}
