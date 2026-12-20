// The one check every approval path runs on a tool call: the bridge for agents that ask per
// call, and the computer tools' own approval for the others.
import { classifyToolCall, readCommand } from './classify'
import { absolutePath } from './paths'
import { lineOf, saveTerminal, terminalState, unfinished } from './terminal-line'

import type { CommandVerdict, NativeCall } from './classify'

/**
 * `input`: what the card shows, the whole line for a terminal write that ends one.
 * `commit`: called once the call ran, so a terminal's state follows only what reached it.
 */
export type GuardVerdict = CommandVerdict & { input: unknown; commit?: () => void }

/** What the agent is told, and what is logged, when nobody approved a destructive call. */
export const GUARD_REFUSAL =
  'Not run: this command can delete or overwrite a lot at once, so it always needs approval in the conversation, and nobody approved it.'

/** The refusal when nobody can answer: generic for a guarded call, so it repeats no part of it. */
export const unanswered = (verdict: CommandVerdict, otherwise: () => string) =>
  verdict.catastrophic ? GUARD_REFUSAL : otherwise()

const LOST: CommandVerdict = {
  catastrophic: true,
  reason: 'continues a terminal line that cannot be read',
}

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

function terminalWrite(input: Fields, data: string): GuardVerdict {
  const terminal = typeof input.terminalId === 'string' ? input.terminalId : ''
  const state = terminalState(terminal)
  const line = lineOf(state, data)
  const read = readCommand(line, state.cwd)
  const next = unfinished(line) ? { open: line, cwd: state.cwd } : { cwd: read.cwd }

  return {
    ...(state.lost ? LOST : read.verdict),
    input: line === data ? input : { ...input, data: line },
    commit: () => {
      saveTerminal(terminal, next)
    },
  }
}

export function guardToolCall(
  name: string | null,
  input: unknown,
  native?: NativeCall,
): GuardVerdict {
  const call = unwrapped(name, input)
  const fields = fieldsOf(call.input)

  if (
    call.name === 'local_terminal' &&
    fields.action === 'write' &&
    typeof fields.data === 'string'
  )
    return terminalWrite(fields, fields.data)

  return { ...classifyToolCall(call.name, call.input, native), input }
}

/** A terminal opened in a folder starts there. */
export function terminalOpened(input: unknown, result: unknown): void {
  const { action, cwd } = fieldsOf(input)
  const { terminalId } = fieldsOf(result)

  if (action !== 'open' || typeof terminalId !== 'string' || typeof cwd !== 'string') return
  saveTerminal(terminalId, { cwd: absolutePath(cwd) ?? undefined })
}
