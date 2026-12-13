// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { PluginOp, Snapshot } from './contract.ts'

/** Never cache a mutation response: it may contain plans from other sessions. */
export function readPluginSnapshot(teamId: string, sessionId?: string): Promise<Snapshot> {
  const list: PluginOp = { kind: 'list', ...(sessionId ? { sessionId } : {}) }

  return window.api.mexericaPlugins(teamId, list)
}
