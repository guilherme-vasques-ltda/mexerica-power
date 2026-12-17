import {
  isToolSearchTitle,
  nuphosToolName,
  parseToolUpdate,
} from '@/lib/claude-code-preview/preview-agent-update'
import { DISPATCH_TOOL } from '@/lib/claude-code-preview/preview-tools/antigravity-dispatcher'
import { dispatchedToolName } from '@/mexerica/dispatched-tool/permission-name'

import { isBergaSession } from './marker'

import type { OpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-acp-session'
import type { KnownTool } from '@/lib/claude-code-preview/unattended-permission'

const coordination = new Set([
  'berga_delegate',
  'berga_overview',
  'berga_propose_bot',
  'berga_stop',
  'list_agent_runtimes',
  'request_user_decision',
  DISPATCH_TOOL,
])

// This only refuses a permission request. The runtime can still ask its usual
// question for an allowed name, and the MCP server still enforces the actual list.
export async function refuseExecution(
  sessionId: string,
  call: OpenAbPermissionRequest['toolCall'],
  known?: KnownTool,
) {
  if (!(await isBergaSession(sessionId))) return false
  if (isToolSearchTitle(call.title)) return false
  const update = parseToolUpdate(call.toolCallId, { ...call })
  const name = update.kind === 'tool' ? nuphosToolName(update.mcpToolId) : null

  return !coordination.has(
    dispatchedToolName(name ?? known?.mcpToolName ?? null, call, known).name ?? '',
  )
}
