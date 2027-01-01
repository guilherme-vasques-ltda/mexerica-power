// The Bot reading its own package never asks the person. The server gives `read_bot_package` only the
// skills and commands of the package this Bot has, so the name is all it can choose.
import { z } from 'zod'

import { nuphosToolName, parseToolUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import { DISPATCH_TOOL } from '@/lib/claude-code-preview/preview-tools/antigravity-dispatcher'

import { UNNAMED } from '../dispatched-tool/permission-name'

import type { OpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-acp-session'
import type { KnownTool } from '@/lib/claude-code-preview/unattended-permission'

export const READ_BOT_PACKAGE = 'read_bot_package'

export const packageItem = z
  .object({
    name: z.string().trim().min(1).max(65),
    file: z.string().trim().min(1).max(512).optional(),
  })
  .strict()

/** What no read is, whatever the call is named. */
const CHANGES = new Set(['execute', 'edit', 'delete', 'move'])

const reads = (name: string | null | undefined, input: unknown) =>
  name === READ_BOT_PACKAGE && packageItem.safeParse(input).success

/** The request names this tool, its dispatcher, or nothing at all, as Codex does. */
function namesIt(toolCall: OpenAbPermissionRequest['toolCall']) {
  const update = parseToolUpdate(toolCall.toolCallId, { ...toolCall })
  const id = update.kind === 'tool' ? update.mcpToolId : undefined
  const tool = nuphosToolName(id)

  return id ? tool === READ_BOT_PACKAGE || tool === DISPATCH_TOOL : toolCall.title === UNNAMED
}

/**
 * Whether the call only reads the Bot's package. `call` is the tool the rules resolved; any call
 * open beside it, which the id may stand for, must be the same kind of read.
 */
export function readsOwnPackage(
  call: { name: string | null; input: unknown },
  { toolCall, mcpApproval }: Pick<OpenAbPermissionRequest, 'toolCall' | 'mcpApproval'>,
  others?: KnownTool[],
) {
  return (
    // codex-acp asks about every MCP call as `execute`, by an id that may be another open call's.
    (mcpApproval ? others !== undefined : !CHANGES.has(toolCall.kind ?? '')) &&
    reads(call.name, call.input) &&
    namesIt(toolCall) &&
    (others ?? []).every(({ mcpToolName, input }) => reads(mcpToolName, input))
  )
}
