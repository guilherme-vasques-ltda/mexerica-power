// Whether a command or a tool call can destroy something in one step. Such a call always
// asks the person, even with Full Access, and is never approved for good.
import { scriptsOf } from './interpreters'
import { absolutePath } from './paths'
import { RULES, forkBomb, redirectsToDisk } from './rules'
import { program, shellWords, unreadable } from './shell-words'

import type { RuleContext } from './rules'
import type { ShellCommand } from './shell-words'

export type CommandVerdict = { catastrophic: false } | { catastrophic: true; reason: string }

/** The folder a command runs in: null when it cannot be known, undefined when nobody said. */
export type Cwd = string | null | undefined

export type CommandRead = { verdict: CommandVerdict; cwd: Cwd }

const SAFE: CommandVerdict = { catastrophic: false }
const MAX_DEPTH = 4
const UNREADABLE = 'runs a shell command that cannot be read'

function verdict(reason: string | null): CommandVerdict {
  return reason ? { catastrophic: true, reason } : SAFE
}

/** Words that run the program after them: `sudo rm`, `env A=1 rm`, `then rm`. */
const LAUNCHERS = new Set([
  ...['sudo', 'doas', 'run0', 'pkexec', 'env', 'nohup', 'time', 'nice', 'ionice', 'timeout'],
  ...['gtimeout', 'command', 'builtin', 'exec', 'xargs', 'stdbuf', 'strace', 'ltrace', 'watch'],
  ...['caffeinate', 'unbuffer', 'setsid', 'busybox', 'parallel', 'chroot', 'flock'],
  ...['then', 'do', 'else', 'elif', 'if', 'while', 'until', '!', '{'],
])
const POSITIONAL = new Set(['chroot', 'flock'])
const MOVES = new Set(['cd', 'pushd', 'chdir', 'set-location', 'sl'])
const ASSIGNMENT = /^[A-Za-z_]\w*=/u
const INFORMATIONAL = /^--(?:help|version|dry-run(?:=.*)?)$/u

/** Where a program may start: after assignments, and after each launcher with its options. */
function programs(words: string[]): number[] {
  const found: number[] = []
  let at = 0

  while (ASSIGNMENT.test(words[at] ?? '')) at += 1
  while (at < words.length) {
    found.push(at)
    const name = program(words[at] ?? '')

    if (!LAUNCHERS.has(name)) break
    at += 1
    if (POSITIONAL.has(name)) {
      while (words[at]?.startsWith('-')) at += 1
      at += 1
    }
    for (let word = words[at]; word !== undefined; word = words[at]) {
      if (ASSIGNMENT.test(word) || /^\d+[smhd]?$/u.test(word)) at += 1
      else if (word.startsWith('-')) {
        at += 1
        if (!word.includes('=') && words[at] !== undefined && !words[at]?.startsWith('-')) {
          found.push(at)
          at += 1
        }
      } else break
    }
  }

  return found
}

/** The folder a command leaves the shell in. */
function movedTo(words: string[], cwd: Cwd): Cwd {
  for (const at of programs(words)) {
    const name = program(words[at] ?? '')

    if (name === 'popd') return null
    if (!MOVES.has(name)) continue
    const target = words.slice(at + 1).find((word) => word === '-' || !word.startsWith('-'))

    if (target === undefined) return absolutePath('~')
    if (target === '-' || unreadable(target)) return null
    if (/^[a-z]:/iu.test(target)) return undefined

    return absolutePath(target, cwd) ?? (cwd === null ? null : undefined)
  }

  return cwd
}

function commandVerdict(command: ShellCommand, context: RuleContext, depth: number) {
  const { words } = command
  const informational = words.some((word) => INFORMATIONAL.test(word))
  const disk = redirectsToDisk(words)

  if (disk) return verdict(disk)
  for (const at of programs(words)) {
    for (const rule of informational ? [] : RULES) {
      const reason = rule(words, at, context)

      if (reason) return verdict(reason)
    }
    const run = scriptsOf(command, at)

    if ('unreadable' in run) return verdict(run.unreadable)
    for (const script of depth < MAX_DEPTH ? run.scripts : []) {
      const inner = classifyAt(script, context.cwd, depth + 1).verdict

      if (inner.catastrophic) return inner
    }
  }

  return SAFE
}

function classifyAt(raw: string, cwd: Cwd, depth: number): CommandRead {
  if (forkBomb(raw)) return { verdict: verdict('starts processes until the computer stops'), cwd }
  let after = cwd

  for (const escapes of [true, false]) {
    const { commands, nested } = shellWords(raw, escapes)
    let here = cwd
    let feeding: string[] = []

    for (const command of commands) {
      if (!command.piped) feeding = []
      const context = {
        cwd: here,
        feeding,
        ...(command.stdin === undefined ? {} : { stdin: command.stdin }),
      }
      const found = commandVerdict(command, context, depth)

      if (found.catastrophic) return { verdict: found, cwd: here }
      here = movedTo(command.words, here)
      feeding = [...feeding, command.words.join(' ')]
    }
    if (escapes) after = here
    for (const inner of depth < MAX_DEPTH ? nested : []) {
      const found = classifyAt(inner, cwd, depth + 1).verdict

      if (found.catastrophic) return { verdict: found, cwd }
    }
  }

  return { verdict: SAFE, cwd: after }
}

/** A command line, read from the folder it runs in, and the folder it leaves the shell in. */
export function readCommand(raw: string, cwd?: Cwd): CommandRead {
  return classifyAt(raw, cwd, 0)
}

export function classifyCommand(raw: string, cwd?: Cwd): CommandVerdict {
  return classifyAt(raw, cwd, 0).verdict
}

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
const COMMAND_FIELDS = ['command', 'CommandLine', 'cmd']
const CWD_FIELDS = ['cwd', 'Cwd', 'dir_path', 'workdir', 'directory', 'working_directory']

const fieldsOf = (input: unknown): Record<string, unknown> =>
  input && typeof input === 'object' && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : {}

const quoted = (word: string) => `'${word.replace(/'/gu, "'\\''")}'`

/** A command given as words, read back as one line the shell would run. */
function joined(words: unknown[]): string | null {
  if (!words.every((word) => typeof word === 'string')) return null

  return words.map((word) => (/[\s;&|`$'"<>()]/u.test(word) ? quoted(word) : word)).join(' ')
}

function workingFolder(fields: Record<string, unknown>): Cwd {
  const named = CWD_FIELDS.map((field) => fields[field]).find((value) => typeof value === 'string')

  return typeof named === 'string' && named ? (absolutePath(named) ?? undefined) : undefined
}

function nativeShell(fields: Record<string, unknown>, native?: NativeCall): CommandVerdict {
  const name = native?.name?.toLowerCase()

  if (name === 'manage_task')
    return fields.Action === 'send_input' && typeof fields.Input === 'string'
      ? classifyCommand(fields.Input)
      : SAFE
  const command = COMMAND_FIELDS.map((field) => fields[field]).find((value) => value !== undefined)
  const cwd = workingFolder(fields)

  if (typeof command === 'string') return classifyCommand(command, cwd)
  if (Array.isArray(command)) {
    const line = joined(command)

    return line === null ? verdict(UNREADABLE) : classifyCommand(line, cwd)
  }
  if (command !== undefined) return verdict(UNREADABLE)
  const shell = native?.kind === 'execute' || (name !== undefined && NATIVE_SHELLS.has(name))

  return shell ? verdict(UNREADABLE) : SAFE
}

/** `name` is the Mexerica tool the call runs, or null for a runtime's own tool. */
export function classifyToolCall(
  name: string | null,
  input: unknown,
  native?: NativeCall,
): CommandVerdict {
  const fields = fieldsOf(input)

  if (name === null) return nativeShell(fields, native)
  if (name === 'local_exec')
    return typeof fields.command === 'string'
      ? classifyCommand(fields.command, workingFolder(fields))
      : SAFE
  if (name === 'local_terminal')
    return fields.action === 'write' && typeof fields.data === 'string'
      ? classifyCommand(fields.data)
      : SAFE
  if (name === 'update_box' && fields.action === 'delete')
    return verdict('deletes a computer and its disk')

  return SAFE
}
