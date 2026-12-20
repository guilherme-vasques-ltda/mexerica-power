// The one check every approval path runs on a tool call: the bridge for agents that ask per
// call, and the computer tools' own approval for the others. Each call is read alone.
import { classifyToolCall } from './classify'

import type { CommandVerdict, NativeCall } from './classify'

export { CONTROL_KEYS, SHOWN_COMMAND_CHARS, TOO_LONG, UNFINISHED_WRITE } from './refusals'

/** `input`: what the card shows. */
export type GuardVerdict = CommandVerdict & { input: unknown }

/** What the agent is told, and what is logged, when nobody approved a destructive call. */
export const GUARD_REFUSAL =
  'Not run: this command can delete or overwrite a lot at once, so it always needs approval in the conversation, and nobody approved it.'

/** The refusal when nobody can answer: generic for a guarded call, so it repeats no part of it. */
export const unanswered = (verdict: CommandVerdict, otherwise: () => string) =>
  verdict.catastrophic ? GUARD_REFUSAL : otherwise()

type Fields = Record<string, unknown>

const fieldsOf = (input: unknown): Fields =>
  input && typeof input === 'object' && !Array.isArray(input) ? (input as Fields) : {}

/** An MCP call a runtime wraps as `{ServerName, ToolName, Arguments}`, as the call it runs. */
function unwrapped(name: string | null, input: unknown): { name: string | null; input: unknown } {
  const fields = fieldsOf(input)

  return name === null && typeof fields.ToolName === 'string' && 'Arguments' in fields
    ? { name: fields.ToolName, input: fields.Arguments }
    : { name, input }
}

export function guardToolCall(
  name: string | null,
  input: unknown,
  native?: NativeCall,
): GuardVerdict {
  const call = unwrapped(name, input)

  return { ...classifyToolCall(call.name, call.input, native), input }
}
