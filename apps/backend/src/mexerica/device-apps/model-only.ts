// The location (MEP-194) and the health summary (MEP-1785) a device app reads go to the model only.
// The runtime also reports each tool's result to the server, which streams it to the chat, mirrors that stream to Redis for a
// reopened tab and keeps it in the turn's steps; the answer of such a call reaches none of them.
import { DEVICE_APP_TOOL } from './approval'
import { isSealedApp } from './types'

const DISPATCHER = 'nuphos_tool'

const fields = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

const named = (name: unknown, tool: string): boolean =>
  typeof name === 'string' && (name === tool || name.endsWith(`_${tool}`))

const text = (value: unknown): value is string => typeof value === 'string'

/** The call and what it wraps: Grok's `tool_input`, and the `arguments` of the dispatcher or Codex. */
function layers(input: unknown): Record<string, unknown>[] {
  const found = [fields(input)]

  for (const layer of found)
    for (const inner of [layer.tool_input, layer.arguments])
      if (inner && typeof inner === 'object') found.push(fields(inner))

  return found
}

/** The result the chat may stream and keep: never a sealed app's, nor a call it can't tell from one. */
export function shownToolOutput(
  toolName: string | null | undefined,
  input: unknown,
  output: unknown,
) {
  const calls = layers(input)
  const inside = calls.flatMap((call) => [call.tool_name, call.tool]).filter(text)

  // Every layer counts, not only the one that runs: a stray field must not decide what is shown.
  if ([toolName, ...inside].some((name) => named(name, DEVICE_APP_TOOL))) {
    const apps = calls.map((call) => call.app).filter(text)

    return apps.length > 0 && !apps.some(isSealedApp) ? output : null
  }
  const unknown =
    [toolName, ...inside].some((name) => named(name, DISPATCHER)) &&
    inside.every((name) => named(name, DISPATCHER)) &&
    !calls.some((call) => text(call.query))

  return unknown ? null : output
}

/** A failed call's error as the runtime reports it, or only the fallback where the result is held back. */
export function shownToolError(
  toolName: string | null | undefined,
  input: unknown,
  update: { contentText?: string; rawOutput?: unknown },
  fallback: string,
): string {
  const error =
    update.contentText ?? (typeof update.rawOutput === 'string' ? update.rawOutput : fallback)

  return shownToolOutput(toolName, input, error) === null ? fallback : error
}
