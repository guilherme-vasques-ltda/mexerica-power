// The text a command hands to an interpreter to run: a shell's `-c` script, a remote command,
// `eval`. Code an interpreter reads that cannot be read here asks instead: piped in, sent as
// a here-document or a here-string, read from `/dev/stdin`, decoded or filled in when it runs.
import { SUBSTITUTION, VARIABLE, unreadable } from './shell-expansions'
import { program, shortOption, withoutRedirects } from './words'

import type { ShellCommand } from './shell-words'

export type Scripts = { scripts: string[] } | { unreadable: string }

const NONE: Scripts = { scripts: [] }
const FED = { unreadable: "runs code sent to an interpreter's input" }
const HIDDEN = { unreadable: 'runs a script that cannot be read before it runs' }

const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'mksh', 'ash', 'fish'])
const POWERSHELL = new Set(['pwsh', 'powershell'])
const SCRIPTING = /^(?:python[\d.]*|perl|ruby|node|php|deno|bun)$/u
const SSH_VALUES = new Set('bcDEeFIiJLlmOoPpQRSWw'.split('').map((letter) => `-${letter}`))
/** A script file that is the interpreter's own input. */
const INPUT_FILE = /^(?:-|\/dev\/stdin|\/dev\/fd\/\d+|\/proc\/[^/]+\/fd\/\d+)$/u

const substituted = (word: string) => word.includes(SUBSTITUTION)

export const fed = (command: ShellCommand) => command.piped || command.stdin !== undefined

function shellScript(command: ShellCommand, rest: string[]): Scripts {
  const flagEnd = rest.findIndex((word) => !word.startsWith('-'))
  const flags = flagEnd === -1 ? rest : rest.slice(0, flagEnd)
  const c = flags.findIndex((word) => shortOption(word, 'c'))

  if (c === -1) {
    const file = flagEnd === -1 ? undefined : rest[flagEnd]

    if (file !== undefined && INPUT_FILE.test(file)) return FED
    if ((file === undefined || flags.some((word) => shortOption(word, 's'))) && fed(command))
      return FED
    if (rest.some(substituted)) return HIDDEN

    return NONE
  }
  const script = rest[c + 1]
  const positional = rest.length > c + 2

  if (script === undefined) return command.piped ? FED : NONE
  if ([VARIABLE, SUBSTITUTION].includes(script.trimStart().charAt(0))) return HIDDEN
  if (positional && (/\$\{?[\d@*]/u.test(script) || unreadable(script))) return HIDDEN

  return { scripts: [script] }
}

function powershellScript(command: ShellCommand, rest: string[]): Scripts {
  if (rest.some((word) => /^-(?:e|ec|enc|encodedcommand)$/iu.test(word))) return HIDDEN
  const c = rest.findIndex((word) => /^-(?:c|command)$/iu.test(word))

  if (c !== -1) return { scripts: [rest.slice(c + 1).join(' ')] }

  return fed(command) && rest.every((word) => word.startsWith('-') || INPUT_FILE.test(word))
    ? FED
    : NONE
}

function scriptingCode(command: ShellCommand, rest: string[]): Scripts {
  const inline = rest.some((word) => /^-[a-z]*[ce]$/iu.test(word))
  const file = rest.find((word) => !word.startsWith('-'))

  if (file !== undefined && INPUT_FILE.test(file)) return FED
  if (fed(command) && (inline || file === undefined)) return FED
  if (!inline && file !== undefined && substituted(file)) return HIDDEN

  return NONE
}

/** The command an ssh call runs on the other computer, after its options and host. */
function remoteCommand(rest: string[]): Scripts {
  for (let at = 0; at < rest.length; at += 1) {
    const word = rest[at] ?? ''

    if (word.startsWith('-')) {
      if (SSH_VALUES.has(word)) at += 1
      continue
    }
    const remote = rest.slice(at + 1).join(' ')

    return remote ? { scripts: [remote] } : NONE
  }

  return NONE
}

export function scriptsOf(command: ShellCommand, at: number): Scripts {
  const name = program(command.words[at] ?? '')
  const rest = withoutRedirects(command.words.slice(at + 1))

  if (SHELLS.has(name)) return shellScript(command, rest)
  if (POWERSHELL.has(name)) return powershellScript(command, rest)
  if (SCRIPTING.test(name)) return scriptingCode(command, rest)
  if (name === 'eval') {
    const text = rest.join(' ')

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
    const c = rest.findIndex((word) => word === '-c' || word === '--command')

    return c === -1 || rest[c + 1] === undefined ? NONE : { scripts: [rest[c + 1] ?? ''] }
  }
  if (name === 'ssh') return remoteCommand(rest)

  return NONE
}
