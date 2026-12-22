import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { db } from '@/lib/db'
import { consumeQuota } from '@/lib/download-handoff-rate-limit'
import { logError } from '@/lib/observability'

import { mcpCallAuditActive } from './capabilities'
import { sanitizeMcpCall } from './record'

import type { McpCallDoc, McpCallRecord } from './record'

export const MCP_CALL_AUDIT_COLLECTION = 'mexerica_mcp_call_audit'
const WRITE_FAILED = new Error('mcp_call_audit_write_failed')
const DAY_MS = 24 * 60 * 60 * 1000

export const mcpCallAudit = () => db().collection<McpCallDoc>(MCP_CALL_AUDIT_COLLECTION)

export async function setupMcpCallAuditIndexes() {
  await mcpCallAudit().createIndexes([
    { key: { expiresAt: 1 }, expireAfterSeconds: 0, name: 'mcp_call_audit_ttl' },
    { key: { teamId: 1, _id: -1 }, name: 'mcp_call_audit_page' },
    { key: { teamId: 1, serverId: 1, _id: -1 }, name: 'mcp_call_audit_server_page' },
    { key: { teamId: 1, status: 1, _id: -1 }, name: 'mcp_call_audit_status_page' },
    { key: { teamId: 1, sessionId: 1 }, name: 'mcp_call_audit_session' },
  ])
}

type Writer = (doc: McpCallDoc) => Promise<unknown>

export type RecordDeps = {
  enabled?: boolean
  retentionDays?: number
  writesPerMinute?: number
  now?: () => Date
  consume?: typeof consumeQuota
  write?: Writer
}

/**
 * Stores one call, after the allowlist. It never throws: a failure to write only loses the
 * row, never the call being audited. Over a team's write limit the row is dropped.
 */
export async function recordMcpCall(input: unknown, deps: RecordDeps = {}): Promise<boolean> {
  try {
    const settings = config.mexericaMcpCallAudit

    if (!(deps.enabled ?? mcpCallAuditActive())) return false
    const record: McpCallRecord | null = sanitizeMcpCall(input)

    if (!record) return false
    const limit = deps.writesPerMinute ?? settings.writesPerMinute
    const verdict = await (deps.consume ?? consumeQuota)({
      key: `mcp-call-audit:${record.teamId}`,
      limit,
      windowSeconds: 60,
    })

    if (verdict !== 'allowed') return false
    const now = (deps.now ?? (() => new Date()))()
    const retentionDays = deps.retentionDays ?? settings.retentionDays
    const doc: McpCallDoc = {
      ...record,
      _id: new ObjectId(),
      expiresAt: new Date(now.getTime() + retentionDays * DAY_MS),
    }

    await (deps.write ?? ((d) => mcpCallAudit().insertOne(d)))(doc)

    return true
  } catch {
    logError('mcp_call_audit.write_failed', WRITE_FAILED)

    return false
  }
}
