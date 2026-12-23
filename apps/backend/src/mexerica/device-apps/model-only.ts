// The location (MEP-194) and the health summary (MEP-1785) a device app reads go to the model only. The runtime also reports each
// tool's result to the server, which streams it to the chat, mirrors that stream to Redis for a
// reopened tab and keeps it in the turn's steps; the answer of such a call reaches none of them.
import { DEVICE_APP_TOOL } from './approval'
import { isSealedApp } from './types'

const DISPATCHER = 'nuphos_tool'
const WRAPPERS_MAX = 4

const fields = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

const named = (name: unknown, tool: string): boolean =>
  typeof name === 'string' && (name === tool || name.endsWith(`_${tool}`))

/** The tool a call runs in the end and its input, out of the dispatcher's and Grok's wrapping. */
function innermost(name: unknown, input: unknown): { name: unknown; input: unknown } {
  let call = { name, input }

  for (let depth = 0; depth < WRAPPERS_MAX; depth += 1) {
    const at = fields(call.input)
    const inner = at.tool_name ?? at.tool

    if (typeof inner !== 'string' || named(call.name, DEVICE_APP_TOOL)) {
      if (typeof at.app === 'string' || !('tool_input' in at)) return call
      call = { name: call.name, input: at.tool_input }
    } else call = { name: inner, input: at.tool_input ?? at.arguments }
  }

  return call
}

/** The result the chat may stream and keep: never a sealed app's, nor a call it can't tell from one. */
export function shownToolOutput(
  toolName: string | null | undefined,
  input: unknown,
  output: unknown,
) {
  const call = innermost(toolName, input)

  if (named(call.name, DISPATCHER)) return null
  if (!named(call.name, DEVICE_APP_TOOL)) return output
  const { app } = fields(call.input)

  return typeof app === 'string' && !isSealedApp(app) ? output : null
}

/** A failed call's error as the runtime reports it, or only the fallback where the result is held back. */
export function shownToolError(
  toolName: string | null | undefined,
  input: unknown,
  update: { contentText?: string; rawOutput?: unknown },
  fallback: string,
): string {
  const text =
    update.contentText ?? (typeof update.rawOutput === 'string' ? update.rawOutput : fallback)

  return shownToolOutput(toolName, input, text) === null ? fallback : text
}
