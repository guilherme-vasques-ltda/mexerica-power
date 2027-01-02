// Whether a command or a tool call can destroy something in one step. Such a call always
// asks the person, even with Full Access, and is never approved for good. A command is read
// in every way a shell may read it and from every folder it may run in: a folder nobody
// confirmed is unknown, and is read as the worst place it could be.
import { ENDLESS, budgetFor, rereads, spend } from './budget'
import { movedTo } from './folders'
import { fed, scriptsOf } from './interpreters'
import { MAX_STARTS, launchedScripts, programs, promptScripts } from './launchers'
import { AGENT_DATA, namesCredential, reachesAgentData, runsAsAgents } from './agent-data'
import { changesInBulk, mutatesCredentials, redirectsToCredentials } from './mutations'
import { goesOut } from './outward'
import { CREDENTIAL_TARGET, UNKNOWN_FOLDER, credentialTarget, folderOf } from './paths'
import { SHOWN_COMMAND_CHARS, TOO_LONG } from './refusals'
import { RULES, dropsDatabase, forkBomb, redirectsToDisk } from './rules'
import { unreadable } from './shell-expansions'
import { COMMAND_FIELDS, fieldsOf, namesShell } from './native-call'
import { READINGS, shellWords } from './shell-words'
import { readWrite } from './terminal-write'
import { joined, namedByGlob, program } from './words'
import { REFLECT, SAFE, both, verdict } from './verdicts'
import { SHELL_NAMES, wrappedLines, wrappedPlaces } from './wrapped'

import type { Budget } from './budget'
import type { NativeCall } from './native-call'
import type { Outward } from './outward'
import type { RuleContext } from './rules'
import type { ShellCommand } from './shell-words'
import type { CommandVerdict } from './verdicts'

export type { CommandVerdict }

const VAULT_ITEM: Outward = { reason: 'opens a Vault item' }
const MAX_DEPTH = 8
const TOO_DEEP = 'nests commands deeper than can be followed'
/** A line that may leave the shell in more folders than this is not followed. */
const MAX_FOLDERS = 32
const UNREADABLE = 'runs a shell command that cannot be read'

/** How a line is reached: how deep, the input it was handed, and how much is left to read. */
type Reach = {
  depth: number
  input?: string[]
  budget: Budget
  asAgents: boolean
  /** The nested lines already read, so the ways of reading a line do not multiply them. */
  read: Set<string>
}

/** A nested line, one level down: asks when it is too deep to be read. */
function innerVerdict(
  script: string,
  folders: string[],
  reach: Reach,
  input?: string[],
): CommandVerdict {
  if (reach.depth >= MAX_DEPTH) return verdict(TOO_DEEP)
  const key = JSON.stringify([script, folders, input])

  // A line met again is not read again, but still counts as one more to run.
  if (reach.read.has(key)) return spend(reach.budget, script.length) ? SAFE : verdict(ENDLESS)
  reach.read.add(key)
  const { input: _, ...rest } = reach

  return lineVerdict(script, folders, {
    ...rest,
    depth: reach.depth + 1,
    ...(input ? { input } : {}),
  })
}

function commandVerdict(command: ShellCommand, context: RuleContext, reach: Reach) {
  const { asAgents } = reach
  const disk = redirectsToDisk(command.words)

  if (disk) return verdict(disk)
  if (redirectsToCredentials(command.words, context.cwd)) return verdict(CREDENTIAL_TARGET)
  if (reachesAgentData(command.words, context.cwd, asAgents)) return verdict(AGENT_DATA)
  const starts = programs(command.words, context.cwd)
  const first = starts[0]
  const wrapped = first ? wrappedPlaces(command.words, first.at) : []

  if (starts.length > MAX_STARTS || wrapped.length > MAX_STARTS)
    return verdict('starts its program through more launchers than can be followed')
  if (first && namedByGlob(first.words, first.at))
    return verdict('runs a program whose name cannot be read before it runs')
  const deferred: { script: string; cwd: string; input?: string[] }[] = promptScripts(
    command.words,
  ).map((script) => ({ script, cwd: context.cwd }))

  if (first)
    for (const script of wrappedLines(command.words, first.at))
      deferred.push({ script, cwd: UNKNOWN_FOLDER })
  const input = fed(command) ? [command.stdin ?? '', ...context.feeding] : undefined
  let result = SAFE

  const places = [
    ...starts,
    ...wrapped.map((at) => ({ at, words: command.words, cwd: UNKNOWN_FOLDER, handedOn: true })),
  ]

  for (const place of places) {
    const { at, words, cwd } = place
    const handedOn = 'handedOn' in place

    if (!handedOn && unreadable(program(words[at] ?? '')))
      return verdict('runs a program whose name cannot be read before it runs')
    for (const rule of RULES) {
      const reason = rule(words, at, { ...context, cwd })

      if (reason) return verdict(reason)
    }
    if (mutatesCredentials(words, at, cwd)) return verdict(CREDENTIAL_TARGET)
    if (!handedOn && changesInBulk(words, at)) result = both(result, REFLECT)
    const outward = handedOn ? null : goesOut(words, at)

    if (outward) result = both(result, { catastrophic: false, outward })
    // Of what a wrapper hands on, only a shell is taken to read the wrapper's input.
    const own =
      handedOn && !SHELL_NAMES.test(program(words[at] ?? ''))
        ? { words, piped: false, narrows: false }
        : { ...command, words }
    const run = scriptsOf(own, at)

    if ('unreadable' in run) return verdict(run.unreadable)
    // `xargs` keeps the input for itself.
    const kept = words.slice(0, at).some((word) => program(word) === 'xargs')

    // What ssh runs starts in a folder on the other computer.
    const from = program(words[at] ?? '') === 'ssh' ? UNKNOWN_FOLDER : cwd

    for (const script of run.scripts)
      deferred.push({ script, cwd: from, ...(input && !kept ? { input } : {}) })
    for (const script of launchedScripts(words, at)) deferred.push({ script, cwd })
  }
  for (const { script, cwd, input: handed } of deferred) {
    const inner = innerVerdict(script, [cwd], reach, handed)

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
  const { input } = reach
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
  for (const inner of nested) {
    const found = innerVerdict(inner, [...seen], reach, reach.input)

    if (found.catastrophic) return found
    result = both(result, found)
  }

  return result
}

function lineVerdict(raw: string, folders: string[], reach: Reach): CommandVerdict {
  if (forkBomb(raw)) return verdict('starts processes until the computer stops')
  if (!spend(reach.budget, raw.length)) return verdict(ENDLESS)
  if (namesCredential(raw)) return verdict(AGENT_DATA)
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
    asAgents: runsAsAgents(cwd ?? ''),
    read: new Set(),
  })

  if (raw.length <= SHOWN_COMMAND_CHARS) return found
  if (found.catastrophic || found.risk) return { ...found, refusal: TOO_LONG(raw.length) }

  return found.outward
    ? { ...found, outward: { ...found.outward, advice: TOO_LONG(raw.length) } }
    : found
}

const CWD_FIELDS = ['cwd', 'Cwd', 'dir_path', 'workdir', 'directory', 'working_directory']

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
  if (Object.values(fields).some((value) => typeof value === 'string' && namesCredential(value)))
    return verdict(AGENT_DATA)

  return namesShell(native) ? verdict(UNREADABLE) : SAFE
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
