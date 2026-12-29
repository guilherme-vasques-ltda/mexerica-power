// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { logEvent } from '@/lib/observability'
import { capture } from '@/lib/posthog'

import { nuphosToolName, parseToolUpdate } from './preview-agent-update'

import type { PreviewWait } from './decision-waiter'
import type { OpenAbPermissionRequest } from './openab-acp-session'
import type { KnownTool } from './unattended-permission'

// Capabilities and connectors outside this list keep their own card policies.
const CHAT_CLOSABLE_TOOLS = new Set([
  'bash',
  'powershell',
  'terminal',
  'execute',
  'read',
  'write',
  'edit',
  'multiedit',
  'notebookedit',
  'glob',
  'grep',
  'local_exec',
  'local_terminal',
  'local_upload',
  'local_download',
  'local_cua',
  'local_browser',
])

// Claude and Codex name a file call only by its ACP kind: the title is a sentence, or missing.
const FILE_KINDS: Partial<Record<string, string>> = { edit: 'edit', read: 'read', search: 'grep' }

export function approvalCardOf(
  tool: OpenAbPermissionRequest['toolCall'],
  known: KnownTool | undefined,
  read: boolean,
) {
  const update = parseToolUpdate(tool.toolCallId, tool)
  const mcpToolId = update.kind === 'tool' ? update.mcpToolId : undefined
  const localTool = nuphosToolName(mcpToolId)

  if (mcpToolId && !localTool) return { toolName: 'OpenAB tool', chatClosable: false }
  const input = tool.rawInput ?? known?.input
  const nativeShell = typeof (input as { command?: unknown } | null)?.command === 'string'
  const fileTool = known?.mcpToolId ? undefined : FILE_KINDS[tool.kind ?? '']
  const name =
    known?.mcpToolName ??
    localTool ??
    tool.name ??
    (nativeShell ? 'bash' : (fileTool ?? tool.title))
  const chatClosable = !read && CHAT_CLOSABLE_TOOLS.has(name.toLowerCase())

  return { toolName: chatClosable ? name : 'OpenAB tool', chatClosable }
}

export function logSupersededPermission(
  wait: PreviewWait,
  conversationOwnerUserId: string,
  count: number,
) {
  const properties = {
    session_id: wait.sessionId,
    conversation_owner_user_id: conversationOwnerUserId,
    active_actor_user_id: wait.userId,
    tool_call_id: wait.ref,
    superseded_count: count,
    source: 'openab_permission_bridge',
    race_order: 'message_before_permission',
  }

  logEvent('info', 'agent.permission.superseded_by_user_message', properties)
  capture('agent_permission_superseded_by_user_message', {
    distinctId: wait.userId,
    properties,
  })
}
