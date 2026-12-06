// The location a device app reads goes to the model only (MEP-194). The runtime also reports each
// tool's result to the server, which streams it to the chat, mirrors that stream to Redis for a
// reopened tab and keeps it in the turn's steps; a location call's answer reaches none of them.
import { DEVICE_APP_TOOL } from './approval'

/** The result the chat may stream and keep: never a location, nor a device app call it can't name. */
export function shownToolOutput(toolName: string | undefined, input: unknown, output: unknown) {
  if (toolName !== DEVICE_APP_TOOL) return output
  const app =
    input && typeof input === 'object' ? (input as Record<string, unknown>).app : undefined

  return typeof app === 'string' && app !== 'location' ? output : null
}
