import { config } from '@/config'

/** What the server announces so an app shows the MCP calls tab only when the audit is on. */
export const mcpCallAuditCapabilities = () => ({
  mcpCallAudit: config.mexericaMcpCallAudit.enabled ? 1 : 0,
})
