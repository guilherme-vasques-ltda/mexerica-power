// The text a command hands to an interpreter to run: a shell's `-c` script, a remote command,
// `eval`. Code an interpreter reads that cannot be read here asks instead: piped in, sent as
// a here-document or a here-string, read from `/dev/stdin`, decoded or filled in when it runs.
import { actsOrHidden, awkActs } from './inline-code'
import { SUBSTITUTION, VARIABLE, unreadable } from './shell-expansions'
import { program, shortOption, withoutRedirects } from './words'

import type { ShellCommand } from './shell-words'

export type Scripts = { scripts: string[] } | { unreadable: string }

const NONE: Scripts = { scripts: [] }
const FED = { unreadable: "runs code sent to an interpreter's input" }
const HIDDEN = { unreadable: 'runs a script that cannot be read before it runs' }
const ACTS = { unreadable: 'runs inline code that can start programs or delete unknown files' }

const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'mksh', 'ash', 'fish'])
const POWERSHELL = new Set(['pwsh', 'powershell'])
const SCRIPTING = /^(?:python[\d.]*|perl|ruby|node|php|deno|bun)$/u
const SSH_VALUES = new Set('bcDEeFIiJLlmOoPpQRSWw'.split('').map((letter) => `-${letter}`))
/** A script file that is the interpreter's own input. */
const INPUT_FILE = /^(?:-|\/dev\/stdin|\/dev\/fd\/\d+|\/proc\/[^/]+\/fd\/\d+)$/u

const substituted = (word: string) => word.includes(SUBSTITUTION)

export const fed = (command: ShellCommand) => command.piped || command.stdin !== undefined

/** Where a shell's options end, and whether `-c` was among them. */
function shellOptions(rest: string[]): { end: number; command: boolean } {
  let at = 0
  let command = false

  for (let word = rest[at]; word && /^[-+]./u.test(word); word = rest[at]) {
    at += 1
    if (word === '--') break
    command ||= shortOption(word, 'c')
    if (/^(?:[-+][a-zA-Z]*[oO]|--rcfile|--init-file)$/u.test(word)) at += 1
  }

  return { end: at, command }
}

function shellScript(command: ShellCommand, rest: string[]): Scripts {
  const { end, command: inline } = shellOptions(rest)
  const script = rest[end]

  if (!inline) {
    if (script !== undefined && INPUT_FILE.test(script)) return FED
    const reads = script === undefined || rest.slice(0, end).some((word) => shortOption(word, 's'))

    if (reads && fed(command)) return FED

    return rest.some(substituted) ? HIDDEN : NONE
  }
  const positional = rest.length > end + 1

  if (script === undefined) return command.piped ? FED : NONE
  if ([VARIABLE, SUBSTITUTION].includes(script.trimStart().charAt(0))) return HIDDEN
  if (positional && (/\$\{?[\d@*]/u.test(script) || unreadable(script))) return HIDDEN

  return { scripts: [script] }
}

function powershellScript(command: ShellCommand, rest: string[]): Scripts {
  // Any prefix of a parameter's name stands for it.
  const named = (word: string, name: string) =>
    word.length > 1 && word.startsWith('-') && name.startsWith(word.slice(1).toLowerCase())

  if (rest.some((word) => named(word, 'encodedcommand') || /^-ec$/iu.test(word))) return HIDDEN
  const c = rest.findIndex((word) => named(word, 'command'))

  if (c !== -1) return { scripts: [rest.slice(c + 1).join(' ')] }

  return fed(command) && rest.every((word) => word.startsWith('-') || INPUT_FILE.test(word))
    ? FED
    : NONE
}

function scriptingCode(command: ShellCommand, name: string, rest: string[]): Scripts {
  const inline = rest.some((word) => /^-[a-z]*[ce]$/iu.test(word))
  const file = rest.find((word) => !word.startsWith('-'))

  if (file !== undefined && INPUT_FILE.test(file)) return FED
  if (fed(command) && (inline || file === undefined)) return FED
  if (actsOrHidden(name, rest)) return ACTS
  if (!inline && file !== undefined && substituted(file)) return HIDDEN

  return NONE
}

/** The command an ssh call runs on the other computer, after its options and host. */
function remoteCommand(command: ShellCommand, rest: string[]): Scripts {
  for (let at = 0; at < rest.length; at += 1) {
    const word = rest[at] ?? ''

    if (word.startsWith('-')) {
      if (SSH_VALUES.has(word)) at += 1
      continue
    }
    const remote = rest.slice(rest[at + 1] === '--' ? at + 2 : at + 1).join(' ')

    if (remote) return { scripts: [remote] }

    return fed(command) ? FED : NONE
  }

  return NONE
}

export function scriptsOf(command: ShellCommand, at: number): Scripts {
  const name = program(command.words[at] ?? '')
  const rest = withoutRedirects(command.words.slice(at + 1))

  if (SHELLS.has(name)) return shellScript(command, rest)
  if (POWERSHELL.has(name)) return powershellScript(command, rest)
  if (SCRIPTING.test(name)) return scriptingCode(command, name, rest)
  if (/^[gmn]?awk$/u.test(name)) return rest.some(awkActs) ? ACTS : NONE
  // These run what their input says.
  if (name === 'at' || name === 'batch') return fed(command) ? FED : NONE
  if (name === 'eval' || name === 'iex' || name === 'invoke-expression') {
    const text = rest.slice(rest[0] === '--' ? 1 : 0).join(' ')

    return unreadable(text) ? HIDDEN : { scripts: [text] }
  }
  if (name === 'source' || name === '.') {
    if (rest[0] !== undefined && INPUT_FILE.test(rest[0])) return FED

    return rest.some(substituted) ? HIDDEN : NONE
  }
  if (name === 'cmd') {
    const c = rest.findIndex((word) => /^\/[ck]$/iu.test(word))

    return c === -1 ? NONE : { scripts: [rest.slice(c + 1).join(' ')] }
  }
  if (name === 'su' || name === 'runuser') {
    const attached = rest.find((word) => word.startsWith('--command='))

    if (attached) return { scripts: [attached.slice(attached.indexOf('=') + 1)] }
    const c = rest.findIndex((word) => word === '--command' || shortOption(word, 'c'))

    if (c !== -1) return rest[c + 1] === undefined ? NONE : { scripts: [rest[c + 1] ?? ''] }

    // `runuser -u x -- program` names its program; without one, the shell reads its input.
    return fed(command) && !rest.includes('--') ? FED : NONE
  }
  if (name === 'ssh') return remoteCommand(command, rest)

  return NONE
}
