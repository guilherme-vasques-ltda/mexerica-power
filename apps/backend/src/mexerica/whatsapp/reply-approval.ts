// In "ask first", a reply to WhatsApp waits for the owner's yes even where Full Access would let
// every other tool run: the owner chose to see each message before it leaves their number.
import { config } from '@/config'
import { nuphosToolName, parseToolUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import { DISPATCH_TOOL } from '@/lib/claude-code-preview/preview-tools/antigravity-dispatcher'

import { REPLY_TOOL } from './bot-tools'
import { whatsappReady } from './capabilities'
import { mongoNumberStore } from './numbers'
import { readSettings } from './settings'

import type { NumberStore } from './numbers'
import type { OpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-acp-session'
import type { KnownTool } from '@/lib/claude-code-preview/unattended-permission'

type ToolCall = OpenAbPermissionRequest['toolCall']

/** The Nuphos tool a permission request runs, a dispatched one read as the tool it runs. */
export function requestedTool(toolCall: ToolCall, known?: KnownTool): string | null {
  const update = parseToolUpdate(toolCall.toolCallId, { ...toolCall })

  if (update.kind !== 'tool') return null
  const tool = nuphosToolName(update.mcpToolId) ?? known?.mcpToolName ?? null
  const input = (update.rawInput ?? known?.input) as { tool?: unknown } | undefined

  return tool === DISPATCH_TOOL && typeof input?.tool === 'string' ? input.tool : tool
}

/** Whether this request is a WhatsApp reply its bot's owner wants to approve first. */
export async function whatsappReplyAsksFirst(
  conversationId: string,
  toolCall: ToolCall,
  known?: KnownTool,
  numbers: Pick<NumberStore, 'get'> | null = whatsappReady(config.mexericaWhatsapp)
    ? mongoNumberStore()
    : null,
): Promise<boolean> {
  if (!numbers || requestedTool(toolCall, known) !== REPLY_TOOL) return false
  const number = await numbers.get(conversationId)

  return !number || readSettings(number.settings).sendMode === 'ask'
}
