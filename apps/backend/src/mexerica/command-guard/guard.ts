// The one check every approval path runs on a tool call: the bridge for agents that ask per
// call, and the computer tools' own approval for the others.
import { classifyCommand, classifyToolCall } from './classify'
import { terminalLine } from './terminal-line'

import type { CommandVerdict } from './classify'

/** `line`: the whole terminal line a write ends, when it differs from the write itself. */
export type GuardVerdict = CommandVerdict & { line?: string }

export function guardToolCall(
  name: string | null,
  input: unknown,
  nativeName?: string,
): GuardVerdict {
  const fields = (input ?? {}) as Record<string, unknown>

  if (name !== 'local_terminal' || fields.action !== 'write' || typeof fields.data !== 'string')
    return classifyToolCall(name, input, nativeName)
  const terminal = typeof fields.terminalId === 'string' ? fields.terminalId : ''
  const line = terminalLine(terminal, fields.data)

  return { ...classifyCommand(line), ...(line === fields.data ? {} : { line }) }
}
