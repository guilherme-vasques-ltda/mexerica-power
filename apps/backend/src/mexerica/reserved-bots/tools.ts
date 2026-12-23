// What a reserved Bot may use. Shell, network, general file tools outside its own folder, computer
// use, connectors and shared authoring are routes whose reach cannot be bounded to the Bot, so they are
// not offered to it at all: this is an allow-list, and a tool added to the product later is out of its
// reach until it is listed here. The agent's own native tools are refused at the permission request
// (see refuseReservedExecution); what an agent's runtime does without asking is outside this boundary.
import {
  isToolSearchTitle,
  nuphosToolName,
  parseToolUpdate,
} from '@/lib/claude-code-preview/preview-agent-update'
import { RENDER_UI_TOOL } from '@/mexerica/chat-ui/render-ui-tool'
import { dispatchedToolName } from '@/mexerica/dispatched-tool/permission-name'
import { titledByItsText } from '@/mexerica/dispatched-tool/title-words'

import { reservedRootOf } from './boundary'

import type { OpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-acp-session'
import type { PreviewToolModule } from '@/lib/claude-code-preview/preview-tool-context'
import type { KnownTool } from '@/lib/claude-code-preview/unattended-permission'

export const RESERVED_ALLOWED_TOOLS: ReadonlySet<string> = new Set([
  // Its own memory (personal ones stay bound to it; a shared one asks its owner).
  'save_memory',
  'memory_get',
  // Its own conversation and tasks.
  'list_recent_conversations',
  'read_conversation',
  'rename_conversation',
  'update_self',
  'list_tasks',
  'report_task',
  'todos',
  'update_session_checkpoint',
  'request_user_decision',
  // The chats its owner put it in: it is the only Bot there, so what it says stays in its boundary.
  'channel_read',
  'channel_post',
  // What it shows its owner.
  'render_chart',
  'render_artifact',
  RENDER_UI_TOOL,
  // Sub-agents inside its boundary; a message that leaves it asks its owner (see threads.ts).
  'create_thread',
  'send_message_to_thread',
  'stop_thread',
  'archive_thread',
  'list_agent_runtimes',
  'update_task',
  'update_thread',
  // Its own folder and notebook.
  'bot_files_list',
  'bot_files_read_link',
  'bot_files_save',
  'bot_files_move',
  'bot_files_trash',
  'bot_files_restore',
  'bot_files_request_delete',
  'notebook_search',
  'notebook_save',
  // Settings it can only read or propose to its owner on a card.
  'mexerica_settings_read',
  'mexerica_settings_propose',
])

/** The modules a reserved Bot is offered: every definition and handler outside the list is dropped. */
export function reservedToolModules(modules: PreviewToolModule[]): PreviewToolModule[] {
  return modules
    .map((module) => ({
      definitions: module.definitions.filter((definition) =>
        RESERVED_ALLOWED_TOOLS.has(String((definition as { name?: unknown }).name)),
      ),
      handlers: (ctx: Parameters<PreviewToolModule['handlers']>[0]) =>
        Object.fromEntries(
          Object.entries(module.handlers(ctx)).filter(([name]) => RESERVED_ALLOWED_TOOLS.has(name)),
        ),
    }))
    .filter((module) => module.definitions.length > 0)
}

/** Whether this session is, or is below, a reserved Bot. */
export async function inReservedBoundary(sessionId: string): Promise<boolean> {
  return (await reservedRootOf(sessionId)) !== null
}

/**
 * Refuses the permission request of any tool outside the list, for a session in a reserved
 * boundary, even with Full Access: it is asked before any bypass. True means refuse.
 */
export async function refuseReservedExecution(
  sessionId: string,
  call: OpenAbPermissionRequest['toolCall'],
  known?: KnownTool,
): Promise<boolean> {
  if (!(await inReservedBoundary(sessionId))) return false
  if (isToolSearchTitle(call.title) && !titledByItsText(call)) return false
  const update = parseToolUpdate(call.toolCallId, { ...call })
  const name = update.kind === 'tool' ? nuphosToolName(update.mcpToolId) : null
  const tool = dispatchedToolName(name ?? known?.mcpToolName ?? null, call, known).name ?? ''

  return !RESERVED_ALLOWED_TOOLS.has(tool)
}
