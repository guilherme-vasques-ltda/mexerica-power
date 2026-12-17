// The tool a permission request runs when it reaches it through the dispatcher.
import { nuphosToolName, parseToolUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import { DISPATCH_TOOL } from '@/lib/claude-code-preview/preview-tools/antigravity-dispatcher'

import type { OpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-acp-session'
import type { KnownTool } from '@/lib/claude-code-preview/unattended-permission'

/** A dispatcher call whose tool is not known yet: every rule reads it as its strictest case. */
export const UNRESOLVED_DISPATCH = `${DISPATCH_TOOL}:unresolved`

function empty(input: unknown) {
  return (
    typeof input === 'object' &&
    input !== null &&
    !Array.isArray(input) &&
    Object.keys(input).length === 0
  )
}

/**
 * Only reading a tool's schema, searching the tools, or naming the dispatcher itself, which
 * runs nothing, as the input itself shows.
 */
function lookup(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false
  const fields = input as Record<string, unknown>

  return (
    fields.tool === DISPATCH_TOOL ||
    (!('arguments' in fields) &&
      (typeof fields.tool === 'string' || typeof fields.query === 'string'))
  )
}

type Named = { name: string | null; input: unknown }
type Asked = { tool: string | null; input: unknown }

function askedCall(toolCall: OpenAbPermissionRequest['toolCall']): Asked {
  const update = parseToolUpdate(toolCall.toolCallId, { ...toolCall })

  return update.kind === 'tool'
    ? { tool: nuphosToolName(update.mcpToolId), input: update.rawInput }
    : { tool: null, input: undefined }
}

function callInput(name: string | null, asked: Asked, known?: KnownTool) {
  // OpenCode asks with an empty input; the call's own update carried it.
  const same = typeof name === 'string' && known?.mcpToolName === name

  return same && empty(asked.input) ? known.input : (asked.input ?? known?.input)
}

function throughDispatcher(asked: Asked, input: unknown, known?: KnownTool): Named {
  if (asked.tool && asked.tool !== DISPATCH_TOOL) return { name: asked.tool, input: asked.input }
  if (lookup(asked.input)) return { name: DISPATCH_TOOL, input: asked.input }
  const inner = known?.mcpToolName

  if (inner && inner !== DISPATCH_TOOL) return { name: inner, input: known.input }

  return lookup(known?.input)
    ? { name: DISPATCH_TOOL, input: known?.input }
    : { name: UNRESOLVED_DISPATCH, input }
}

/**
 * `name` as the rules should see it: a dispatcher call becomes the tool it runs, stays the
 * dispatcher only for a lookup, and is `UNRESOLVED_DISPATCH` while neither is known.
 */
export function dispatchedToolName(
  name: string | null,
  toolCall: OpenAbPermissionRequest['toolCall'],
  known?: KnownTool,
): Named {
  const asked = askedCall(toolCall)
  const input = callInput(name, asked, known)

  return name === DISPATCH_TOOL ? throughDispatcher(asked, input, known) : { name, input }
}
