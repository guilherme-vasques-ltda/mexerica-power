// Whether a command or a tool call can destroy something in one step. Such a call always
// asks the person, even with Full Access, and is never approved for good.
import { isCriticalPath } from './paths'
import { RULES, lineRule } from './rules'
import { program, shellWords } from './shell-words'

export type CommandVerdict = { catastrophic: false } | { catastrophic: true; reason: string }

const SAFE: CommandVerdict = { catastrophic: false }
const MAX_DEPTH = 4
const UNREADABLE = 'runs a shell command that cannot be read'

function verdict(reason: string | null): CommandVerdict {
  return reason ? { catastrophic: true, reason } : SAFE
}

const HERE = new Set(['*', '.', './', './*'])

/** After \`cd /\` or \`cd ~\`, \`*\` and \`.\` are that folder. */
function inCriticalFolder(words: string[]): string[] {
  return words.map((word) => (HERE.has(word) ? '/' : word))
}

function changesToCritical(words: string[], critical: boolean): boolean {
  const at = words.findIndex((word) => program(word) === 'cd' || program(word) === 'pushd')

  if (at === -1) return critical
  const target = words[at + 1]

  return target === undefined || isCriticalPath(target)
}

function classifyAt(raw: string, depth: number): CommandVerdict {
  const whole = lineRule(raw)

  if (whole) return verdict(whole)

  for (const escapes of [true, false]) {
    const { commands, nested } = shellWords(raw, escapes)

    let critical = false

    for (const command of commands) {
      const words = critical ? inCriticalFolder(command) : command

      for (let at = 0; at < words.length; at += 1)
        for (const rule of RULES) {
          const reason = rule(words, at)

          if (reason) return verdict(reason)
        }
      critical = changesToCritical(command, critical)
    }
    if (depth < MAX_DEPTH)
      for (const inner of nested) {
        const found = classifyAt(inner, depth + 1)

        if (found.catastrophic) return found
      }
  }

  return SAFE
}

export function classifyCommand(raw: string): CommandVerdict {
  return classifyAt(raw, 0)
}

/** Names a runtime gives its own shell tool. */
const NATIVE_SHELLS = new Set([
  'bash',
  'shell',
  'terminal',
  'execute',
  'exec_command',
  'run_shell_command',
])

const fieldsOf = (input: unknown): Record<string, unknown> =>
  input && typeof input === 'object' && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : {}

const quoted = (word: string) => `'${word.replace(/'/gu, "'\\''")}'`

/** A command given as words, read back as one line the shell would run. */
function joined(words: unknown[]): string | null {
  if (!words.every((word) => typeof word === 'string')) return null

  return words.map((word) => (/[\s;&|`$'"]/u.test(word) ? quoted(word) : word)).join(' ')
}

function nativeShell(input: Record<string, unknown>, nativeName?: string): CommandVerdict {
  const { command } = input

  if (typeof command === 'string') return classifyCommand(command)
  if (Array.isArray(command)) {
    const line = joined(command)

    return line === null ? verdict(UNREADABLE) : classifyCommand(line)
  }
  if (command !== undefined) return verdict(UNREADABLE)

  return nativeName && NATIVE_SHELLS.has(nativeName.toLowerCase()) ? verdict(UNREADABLE) : SAFE
}

/**
 * `name` is the Mexerica tool the call runs, or null for a runtime's own tool, which
 * `nativeName` names when the runtime says.
 */
export function classifyToolCall(
  name: string | null,
  input: unknown,
  nativeName?: string,
): CommandVerdict {
  const fields = fieldsOf(input)

  if (name === null) return nativeShell(fields, nativeName)
  if (name === 'local_exec')
    return typeof fields.command === 'string' ? classifyCommand(fields.command) : SAFE
  if (name === 'local_terminal')
    return fields.action === 'write' && typeof fields.data === 'string'
      ? classifyCommand(fields.data)
      : SAFE
  if (name === 'update_box' && (fields.action === 'delete' || fields.action === 'restore'))
    return verdict('deletes a computer and its disk')

  return SAFE
}
