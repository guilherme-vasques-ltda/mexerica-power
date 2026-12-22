// The tool a permission request runs when it reaches it through the dispatcher.
import { nuphosToolName, parseToolUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import { DISPATCH_TOOL } from '@/lib/claude-code-preview/preview-tools/antigravity-dispatcher'

import { viaDispatcher } from './call-shape'

import type {
  OpenAbPermissionOption,
  OpenAbPermissionRequest,
} from '@/lib/claude-code-preview/openab-acp-session'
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

/** What a request is called when the agent sent no title: codex-acp asks by the call's id alone. */
export const UNNAMED = 'OpenAB tool request'

/** The title of the call it asks about: the tool, by the call's own update, or the command. */
function titleOf(title: string, name: string | null, input: unknown, known?: KnownTool) {
  if (title !== UNNAMED) return title
  if (name && name !== UNRESOLVED_DISPATCH) return `mcp__nuphos-tools__${name}`
  const command = (input as { command?: unknown } | null | undefined)?.command

  return known?.mcpToolId ?? (typeof command === 'string' && command ? command : title)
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

/** The tool one side names, or null when it names only the dispatcher with nothing to run. */
function named(tool: string | null | undefined, input: unknown) {
  if (tool !== DISPATCH_TOOL) return tool ?? null

  return lookup(input) ? DISPATCH_TOOL : null
}

/**
 * `name` as the rules should see it: a dispatcher call becomes the tool it runs, stays the
 * dispatcher only for a lookup, and is `UNRESOLVED_DISPATCH` while neither is known or while
 * the request and the call's own update name different tools.
 */
export function dispatchedToolName(
  name: string | null,
  toolCall: OpenAbPermissionRequest['toolCall'],
  known?: KnownTool,
): Named {
  const asked = askedCall(toolCall)
  const input = callInput(name, asked, known)
  const fromRequest = named(asked.tool, asked.input)
  const fromKnown = named(known?.mcpToolName, known?.input)

  if (fromRequest && fromKnown && fromRequest !== fromKnown)
    return { name: UNRESOLVED_DISPATCH, input }

  return name === DISPATCH_TOOL ? throughDispatcher(asked, input, known) : { name, input }
}

/**
 * A permission request as every rule, card and record should see it: the tool it runs, the
 * input it runs with, and whether it runs through the dispatcher, which no answer may
 * approve for good.
 */
export function permissionCall(toolCall: OpenAbPermissionRequest['toolCall'], known?: KnownTool) {
  const update = parseToolUpdate(toolCall.toolCallId, { ...toolCall })
  const fromUpdate = update.kind === 'tool' ? nuphosToolName(update.mcpToolId) : null
  const { name, input } = dispatchedToolName(
    known?.mcpToolName ?? fromUpdate ?? nuphosToolName(toolCall.title),
    toolCall,
    known,
  )
  const dispatched = name === UNRESOLVED_DISPATCH || viaDispatcher(toolCall)
  const inner =
    dispatched && name !== null && name !== UNRESOLVED_DISPATCH && name !== DISPATCH_TOOL

  return {
    name,
    input,
    dispatched,
    known: { ...known, ...(name ? { mcpToolName: name } : {}), input },
    shown: {
      ...toolCall,
      title: titleOf(toolCall.title, name, input, known),
      ...(inner ? { title: `mcp__nuphos-tools__${name}`, name } : {}),
      ...(input === undefined ? {} : { rawInput: input }),
    },
  }
}

/** The option a person's answer selects; through the dispatcher a standing approval counts once. */
export function answeredOption(
  options: OpenAbPermissionOption[],
  shownOptions: OpenAbPermissionOption[],
  optionId: unknown,
  dispatched: boolean,
) {
  const option = (dispatched ? options : shownOptions).find((each) => each.optionId === optionId)

  return dispatched && option?.kind === 'allow_always'
    ? options.find((each) => each.kind === 'allow_once')
    : option
}
