import { config } from '@/config'
import { redisEnabled } from '@/lib/redis'

/**
 * The audit runs only when it is switched on and the shared write limit can hold: without
 * Redis the limit is not enforced, so the audit is unavailable in that mode.
 */
export const mcpCallAuditActive = (
  enabled = config.mexericaMcpCallAudit.enabled,
  shared = redisEnabled(),
) => enabled && shared

/** What the server announces so an app shows the MCP calls tab only when the audit is on. */
export const mcpCallAuditCapabilities = (active = mcpCallAuditActive()) =>
  active ? { mcpCallAudit: 1 } : {}
