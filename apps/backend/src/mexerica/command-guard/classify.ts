// Whether a command or a tool call can destroy something in one step. Such a call always
// asks the person, even with Full Access, and is never approved for good. A command is read
// in every way a shell may read it and from every folder it may run in: a folder nobody
// confirmed is unknown, and is read as the worst place it could be.
import { ENDLESS, budgetFor, rereads, spend } from './budget'
import { fed, scriptsOf } from './interpreters'
import { MAX_STARTS, launchedScripts, programs, promptScripts } from './launchers'
import { changesInBulk, mutatesCredentials, redirectsToCredentials } from './mutations'
import { goesOut } from './outward'
import {
  CREDENTIAL_TARGET,
  UNKNOWN_FOLDER,
  absolutePath,
  credentialTarget,
  folderOf,
} from './paths'
import { SHOWN_COMMAND_CHARS, TOO_LONG } from './refusals'
import { RULES, dropsDatabase, forkBomb, redirectsToDisk } from './rules'
import { unreadable } from './shell-expansions'
import { READINGS, shellWords } from './shell-words'
import { readWrite } from './terminal-write'
import { joined, program } from './words'

import type { Budget } from './budget'
import type { Outward } from './outward'
import type { RuleContext } from './rules'
import type { ShellCommand } from './shell-words'

/**
 * `refusal`: what the agent is told when the call is refused without a card. `outward`: the
 * call sends work out or opens a secret, which only a delegated Task asks for.
 */
export type CommandVerdict =
  | { catastrophic: false; risk?: 'reflect'; outward?: Outward; refusal?: string }
  | { catastrophic: true; risk?: never; outward?: never; reason: string; refusal?: string }

const SAFE: CommandVerdict = { catastrophic: false }
const REFLECT: CommandVerdict = { catastrophic: false, risk: 'reflect' }
const VAULT_ITEM: Outward = { reason: 'opens a Vault item' }
const MAX_DEPTH = 4
/** A line that may leave the shell in more folders than this is not followed. */
const MAX_FOLDERS = 32
const UNREADABLE = 'runs a shell command that cannot be read'
const MOVES = new Set(['cd', 'pushd', 'chdir', 'set-location', 'sl'])

/** How a line is reached: how deep, the input it was handed, and how much is left to read. */
type Reach = { depth: number; input?: string[]; budget: Budget }

function verdict(reason: string | null): CommandVerdict {
  return reason ? { catastrophic: true, reason } : SAFE
}

/** Two harmless-in-one-step verdicts as one: a card outranks advice to say it another way. */
function both(one: CommandVerdict, other: CommandVerdict): CommandVerdict {
  const risk = one.risk ?? other.risk
  const outward = one.outward && !one.outward.advice ? one.outward : (other.outward ?? one.outward)

  return { catastrophic: false, ...(risk && { risk }), ...(outward && { outward }) }
}

/** The folder a command leaves the shell in, when it ran in `cwd`. */
function movedTo(words: string[], cwd: string): string {
  for (const start of programs(words, cwd)) {
    const name = program(start.words[start.at] ?? '')

    if (name === 'popd') return UNKNOWN_FOLDER
    if (!MOVES.has(name)) continue
    const rest = start.words.slice(start.at + 1)
    const target = rest.find((word) => word === '-' || !word.startsWith('-'))

    if (target === undefined) return absolutePath('~')

    return target === '-' ? UNKNOWN_FOLDER : folderOf(target, start.cwd)
  }

  return cwd
}

function commandVerdict(command: ShellCommand, context: RuleContext, { depth, budget }: Reach) {
  const disk = redirectsToDisk(command.words)

  if (disk) return verdict(disk)
  if (redirectsToCredentials(command.words, context.cwd)) return verdict(CREDENTIAL_TARGET)
  const starts = programs(command.words, context.cwd)

  if (starts.length > MAX_STARTS)
    return verdict('starts its program through more launchers than can be followed')
  const deferred: { script: string; cwd: string; input?: string[] }[] = promptScripts(
    command.words,
  ).map((script) => ({ script, cwd: context.cwd }))
  const input = fed(command) ? [command.stdin ?? '', ...context.feeding] : undefined
  let result = SAFE

  for (const { at, words, cwd } of starts) {
    if (unreadable(program(words[at] ?? '')))
      return verdict('runs a program whose name cannot be read before it runs')
    for (const rule of RULES) {
      const reason = rule(words, at, { ...context, cwd })

      if (reason) return verdict(reason)
    }
    if (mutatesCredentials(words, at, cwd)) return verdict(CREDENTIAL_TARGET)
    if (changesInBulk(words, at)) result = both(result, REFLECT)
    const outward = goesOut(words, at)

    if (outward) result = both(result, { catastrophic: false, outward })
    const run = scriptsOf({ ...command, words }, at)

    if ('unreadable' in run) return verdict(run.unreadable)
    // `xargs` keeps the input for itself.
    const own = words.slice(0, at).some((word) => program(word) === 'xargs')

    for (const script of run.scripts)
      deferred.push({ script, cwd, ...(input && !own ? { input } : {}) })
    for (const script of launchedScripts(words, at)) deferred.push({ script, cwd })
  }
  for (const { script, cwd, input: handed } of depth < MAX_DEPTH ? deferred : []) {
    const inner = lineVerdict(script, [cwd], {
      depth: depth + 1,
      budget,
      ...(handed ? { input: handed } : {}),
    })

    if (inner.catastrophic) return inner
    result = both(result, inner)
  }

  return result
}

/**
 * A command runs in the folder the one before it left the shell in when it runs only after
 * that one succeeded (`cd x && rm`); otherwise in any folder the line went through.
 */
function readingVerdict(
  raw: string,
  folders: string[],
  reach: Reach,
  escapes: boolean,
  comments: boolean,
) {
  const { depth, input } = reach
  const { commands, nested } = shellWords(raw, { escapes, comments })
  const seen = new Set(folders)
  let left = folders
  let feeding: string[] = []
  let result = SAFE

  for (const written of commands) {
    const here = written.narrows ? left : [...seen]
    const inherits =
      input !== undefined &&
      !written.piped &&
      written.stdin === undefined &&
      !written.words.includes('<')
    const command = inherits ? { ...written, piped: true } : written

    if (!written.piped) feeding = inherits ? input : []
    if (!spend(reach.budget, feeding.length + rereads(command.words, here))) return verdict(ENDLESS)
    for (const cwd of here) {
      const context = {
        cwd,
        feeding,
        ...(command.stdin === undefined ? {} : { stdin: command.stdin }),
      }
      const found = commandVerdict(command, context, reach)

      if (found.catastrophic) return found
      result = both(result, found)
    }
    left = [...new Set(here.map((cwd) => movedTo(command.words, cwd)))]
    for (const cwd of left) seen.add(cwd)
    if (seen.size > MAX_FOLDERS) return verdict('moves through more folders than can be followed')
    feeding = [...feeding, command.words.join(' ')]
  }
  for (const inner of depth < MAX_DEPTH ? nested : []) {
    const found = lineVerdict(inner, [...seen], { ...reach, depth: depth + 1 })

    if (found.catastrophic) return found
    result = both(result, found)
  }

  return result
}

function lineVerdict(raw: string, folders: string[], reach: Reach): CommandVerdict {
  if (forkBomb(raw)) return verdict('starts processes until the computer stops')
  if (!spend(reach.budget, raw.length)) return verdict(ENDLESS)
  let result = SAFE

  for (const { escapes, comments } of READINGS) {
    const found = readingVerdict(raw, folders, reach, escapes, comments)

    if (found.catastrophic) return found
    result = both(result, found)
  }

  return result
}

/** A command line, read from the folder it runs in: unknown when nobody confirmed it. */
export function classifyCommand(raw: string, cwd?: string | null): CommandVerdict {
  const found = lineVerdict(raw, [cwd ?? UNKNOWN_FOLDER], {
    depth: 0,
    budget: budgetFor(raw),
  })

  if (raw.length <= SHOWN_COMMAND_CHARS) return found
  if (found.catastrophic || found.risk) return { ...found, refusal: TOO_LONG(raw.length) }

  return found.outward
    ? { ...found, outward: { ...found.outward, advice: TOO_LONG(raw.length) } }
    : found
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

/** The folder a runtime runs its own shell tool in, as the call names it. */
function workingFolder(fields: Record<string, unknown>): string {
  const named = CWD_FIELDS.map((field) => fields[field]).find((value) => typeof value === 'string')

  return typeof named === 'string' && named ? folderOf(named, UNKNOWN_FOLDER) : UNKNOWN_FOLDER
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
  if (Array.isArray(command))
    return command.every((word) => typeof word === 'string')
      ? classifyCommand(joined(command), cwd)
      : verdict(UNREADABLE)
  if (command !== undefined) return verdict(UNREADABLE)
  const shell = native?.kind === 'execute' || (name !== undefined && NATIVE_SHELLS.has(name))

  return shell ? verdict(UNREADABLE) : SAFE
}

/** Input typed into a running shell or program, which may be a database client. */
function terminalWrite(data: string): CommandVerdict {
  const { line, refused } = readWrite(data)

  if (refused) return { catastrophic: true, ...refused }
  const found = classifyCommand(line)

  return !found.catastrophic && dropsDatabase(line) ? verdict('deletes a database') : found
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
    return typeof fields.command === 'string' ? classifyCommand(fields.command) : SAFE
  if (name === 'local_terminal')
    return fields.action === 'write' && typeof fields.data === 'string'
      ? terminalWrite(fields.data)
      : SAFE
  if (
    name === 'local_download' &&
    typeof fields.path === 'string' &&
    credentialTarget([fields.path], UNKNOWN_FOLDER)
  )
    return verdict(CREDENTIAL_TARGET)
  if (name === 'vault_get') return { catastrophic: false, outward: VAULT_ITEM }
  if (name === 'update_box' && fields.action === 'delete')
    return verdict('deletes a computer and its disk')

  return SAFE
}
