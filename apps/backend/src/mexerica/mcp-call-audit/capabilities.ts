import { config } from '@/config'

/** What the server announces so an app shows the MCP calls tab only when the audit is on. */
export const mcpCallAuditCapabilities = (enabled = config.mexericaMcpCallAudit.enabled) =>
  enabled ? { mcpCallAudit: 1 } : {}
