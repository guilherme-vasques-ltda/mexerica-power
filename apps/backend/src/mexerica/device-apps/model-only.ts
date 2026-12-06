// The location a device app reads goes to the model only (MEP-194). The runtime also reports each
// tool's result to the server, which streams it to the chat, mirrors that stream to Redis for a
// reopened tab and keeps it in the turn's steps; a location call's answer reaches none of them.
import { DEVICE_APP_TOOL } from './approval'

/** The result the chat may stream and keep: never a location, nor a device app call it can't name. */
export function shownToolOutput(
  toolName: string | null | undefined,
  input: unknown,
  output: unknown,
) {
  if (toolName !== DEVICE_APP_TOOL) return output
  const app =
    input && typeof input === 'object' ? (input as Record<string, unknown>).app : undefined

  return typeof app === 'string' && app !== 'location' ? output : null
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
