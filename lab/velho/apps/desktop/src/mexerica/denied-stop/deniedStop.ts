import type { Part, ToolPart } from '../../components/agent/panel/parts'

// A tool the conversation's permissions refused, as the server or the engine reports it.
const DENIED = [
  /^permission denied$/i,
  /user denied permission/i,
  /^permission request timed out$/i,
]

/**
 * The refused tool a turn ended on, when the engine said nothing after it: some engines
 * (Antigravity) end the turn at a refusal instead of answering, which would otherwise leave
 * the chat silent. Null when the turn went on, or ended any other way.
 */
export function stoppedAfterDenial(parts: readonly Part[]): ToolPart | null {
  let denied: ToolPart | null = null

  for (const part of parts) {
    if (part.type === 'tool')
      denied =
        part.state === 'output-error' &&
        DENIED.some((pattern) => pattern.test(part.errorText ?? ''))
          ? part
          : null
    else if (part.type === 'text' && part.text.trim()) denied = null
  }

  return denied
}
