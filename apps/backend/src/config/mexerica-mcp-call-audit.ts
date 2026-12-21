import { bool, boundedInt } from './env'

/** MCP call audit (MEP-1574 slice 6): safe metadata of each tool call. Off unless set to true. */
export function mexericaMcpCallAuditConfig() {
  return {
    enabled: bool('MEXERICA_MCP_CALL_AUDIT', false),
    retentionDays: boundedInt('MEXERICA_MCP_CALL_AUDIT_RETENTION_DAYS', 7, { min: 1, max: 90 }),
    writesPerMinute: boundedInt('MEXERICA_MCP_CALL_AUDIT_WRITES_PER_MINUTE', 600, {
      min: 1,
      max: 100_000,
    }),
  }
}
