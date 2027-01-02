// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { nuphosToolName, parseToolUpdate } from './preview-agent-update'

import type { OpenAbPermissionRequest } from './openab-acp-session'
import type { KnownTool } from './unattended-permission'

// Older apps use this tool list to decide when they can queue a message.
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
