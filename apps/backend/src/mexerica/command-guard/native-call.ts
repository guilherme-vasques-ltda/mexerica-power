// A call to a runtime's own tool, as the runtime describes it.
/** What the runtime says of its own tool: the name it gives it, and the protocol's kind. */
export type NativeCall = { name?: string; kind?: string }

const NATIVE_SHELLS = new Set([
  'bash',
  'shell',
  'terminal',
  'execute',
  'exec_command',
  'run_shell_command',
  'run_command',
])

export const COMMAND_FIELDS = ['command', 'CommandLine', 'cmd']

export const fieldsOf = (input: unknown): Record<string, unknown> =>
  input && typeof input === 'object' && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : {}

export const namesShell = (native?: NativeCall) =>
  native?.kind === 'execute' || NATIVE_SHELLS.has(native?.name?.toLowerCase() ?? '')

/** Whether the call is a command in the runtime's own terminal. */
export function runsNativeShell(name: string | null, input: unknown, native?: NativeCall): boolean {
  const fields = fieldsOf(input)

  return (
    name === null &&
    (namesShell(native) || COMMAND_FIELDS.some((field) => fields[field] !== undefined))
  )
}
