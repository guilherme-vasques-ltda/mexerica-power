import { nuphosToolName, parseToolUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import { DISPATCH_TOOL } from '@/lib/claude-code-preview/preview-tools/antigravity-dispatcher'
import { dispatchedToolName } from '@/mexerica/dispatched-tool/permission-name'
import { isToolSearch } from '@/mexerica/dispatched-tool/title-words'

import { PERSONAL_AREA_TOOLS } from '../personal-areas-tools'

import { bergaFullAccess } from './full-access'
import { isBergaSession } from './marker'
import { BERGA_MEMORY_TOOLS } from './memory'

import type { OpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-acp-session'
import type { KnownTool } from '@/lib/claude-code-preview/unattended-permission'

const coordination = new Set([
  'berga_bots',
  'berga_delegate',
  'berga_director_lessons',
  'berga_director_settings',
  'berga_overview',
  'berga_propose_bot',
  'berga_propose_loop_action',
  'berga_stop',
  'berga_tower',
  'loop_schedule',
  'loop_list',
  'loop_report',
  'loop_resolve',
  'mexerica_docs',
  'list_agent_runtimes',
  'request_user_decision',
  DISPATCH_TOOL,
  ...Object.keys(PERSONAL_AREA_TOOLS),
  ...BERGA_MEMORY_TOOLS,
])

// This only refuses a permission request. The runtime can still ask its usual
// question for an allowed name, and the MCP server still enforces the actual list.
// With full access Berga refuses nothing here: its calls ask like a Bot's do.
export async function refuseExecution(
  sessionId: string,
  call: OpenAbPermissionRequest['toolCall'],
  known?: KnownTool,
) {
  if (bergaFullAccess() || !(await isBergaSession(sessionId))) return false
  if (isToolSearch(call)) return false
  const update = parseToolUpdate(call.toolCallId, { ...call })
  const name = update.kind === 'tool' ? nuphosToolName(update.mcpToolId) : null

  return !coordination.has(
    dispatchedToolName(name ?? known?.mcpToolName ?? null, call, known).name ?? '',
  )
}
