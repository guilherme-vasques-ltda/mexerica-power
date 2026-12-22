import { parseToolUpdate } from '@/lib/claude-code-preview/preview-agent-update'

import { listedToolRisk } from './session-tools'

import type { ToolRisk } from './tool-declaration'
import type { OpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-acp-session'
import type { KnownTool } from '@/lib/claude-code-preview/unattended-permission'

/**
 * The `risk` field of a common approval card. Codex asks by the call's id alone, so the name
 * the call itself gave is read too. Nothing when the engine does not name the tool.
 */
export function permissionToolRisk(
  viewer: { sessionId: string; userId: string },
  toolCall: OpenAbPermissionRequest['toolCall'],
  known?: KnownTool,
): { risk?: ToolRisk } {
  const update = parseToolUpdate(toolCall.toolCallId, { ...toolCall })
  const named = update.kind === 'tool' ? update.mcpToolId : undefined
  const risk = listedToolRisk(viewer, named ?? known?.mcpToolId)

  return risk ? { risk } : {}
}
