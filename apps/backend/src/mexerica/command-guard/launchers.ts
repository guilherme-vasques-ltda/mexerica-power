// The words that only launch the program after them: `sudo`, `env`, `nohup`, `timeout`,
// `xargs`, a shell keyword. A command is read from every place its program may start, in the
// folder a launcher moves it to, with the words `xargs` adds. A launcher that hands its
// program the text of a script (`watch`, `sudo -s`, `env -S`, `parallel`, `find -exec`)
// hands that text over to be read as a command line of its own, and so do an alias, a trap
// and a prompt, which keep code for the shell to run later.
import { folderOf } from './paths'
import { VARIABLE, unreadable } from './shell-expansions'
import { joined, program, shortOption } from './words'

/** A place a program may start: its word, the words it gets, and the folder it runs in. */
export type Start = { at: number; words: string[]; cwd: string }

const LAUNCHERS = new Set([
  ...['sudo', 'doas', 'run0', 'pkexec', 'env', 'nohup', 'time', 'nice', 'ionice', 'timeout'],
  ...['gtimeout', 'command', 'builtin', 'exec', 'xargs', 'stdbuf', 'strace', 'ltrace', 'watch'],
  ...['caffeinate', 'unbuffer', 'setsid', 'busybox', 'chroot', 'flock'],
  ...['then', 'do', 'else', 'elif', 'if', 'while', 'until', '!', '{'],
])
const POSITIONAL = new Set(['chroot', 'flock'])
const ASSIGNMENT = /^[A-Za-z_]\w*=/u
const DURATION = /^\d+(?:\.\d+)?[smhd]?$/u
/** The option that moves a launcher's program to another folder. */
const CHDIR: Record<string, RegExp> = {
  env: /^(?:-C|--chdir=?)(.*)$/su,
  sudo: /^(?:-D|--chdir=?)(.*)$/su,
}

/** xargs adds the words it reads to its command, or puts them where its replace string is. */
function xargsWords(words: string[], from: number): string[] {
  let replace: string | undefined
  let at = from

  for (let word = words[at]; word?.startsWith('-'); word = words[at]) {
    at += 1
    const found = /^(?:-I|-i|--replace=?)(.*)$/su.exec(word)

    if (!found) continue
    replace = found[1] || (word === '-I' ? words[at] : '{}')
    if (word === '-I') at += 1
  }
  const filled = words.map((word, index) =>
    index < at || !replace ? word : word.split(replace).join(VARIABLE),
  )

  return [...filled, ...(at < words.length ? [] : ['echo']), VARIABLE]
}

/** A command with more places its program may start than this is not followed. */
export const MAX_STARTS = 32

/**
 * Where a program may start: after assignments, and after each launcher with its options. Stops
 * at one more than `MAX_STARTS`.
 */
export function programs(command: string[], cwd: string): Start[] {
  const found: Start[] = []
  let words = command
  let folder = cwd
  let at = 0

  while (ASSIGNMENT.test(words[at] ?? '')) at += 1
  while (at < words.length && found.length <= MAX_STARTS) {
    found.push({ at, words, cwd: folder })
    const name = program(words[at] ?? '')

    if (!LAUNCHERS.has(name)) break
    at += 1
    if (name === 'xargs') words = xargsWords(words, at)
    if (POSITIONAL.has(name)) {
      while (words[at]?.startsWith('-')) at += 1
      at += 1
    }
    for (let word = words[at]; word !== undefined; word = words[at]) {
      if (found.length > MAX_STARTS) break
      if (ASSIGNMENT.test(word) || DURATION.test(word)) at += 1
      else if (word.startsWith('-')) {
        at += 1
        const chdir = CHDIR[name]?.exec(word)

        if (chdir) folder = folderOf(chdir[1] || (words[at] ?? ''), folder)
        if (!word.includes('=') && words[at] !== undefined && !words[at]?.startsWith('-')) {
          found.push({ at, words, cwd: folder })
          at += 1
        }
      } else break
    }
  }

  return found
}

/** Where a command may start after options, when an option may or may not take a value. */
function afterOptions(rest: string[]): number[] {
  const found: number[] = []
  let at = 0

  for (let word = rest[at]; word?.startsWith('-'); word = rest[at]) {
    at += 1
    if (!word.includes('=') && rest[at] !== undefined && !rest[at]?.startsWith('-')) {
      found.push(at)
      at += 1
    }
  }

  return [...found, at]
}

/** The script from each place it may start; from too many, one that cannot be read. */
const scriptsFrom = (rest: string[], scripts: (start: number) => string[]): string[] => {
  const starts = afterOptions(rest)

  return starts.length > MAX_STARTS ? [VARIABLE] : starts.flatMap(scripts)
}

/** The value of an option, given as the next word or after `=` or the letter. */
function optionValue(rest: string[], option: RegExp): string | undefined {
  for (const [index, word] of rest.entries()) {
    const found = option.exec(word)

    if (found) return found[1] || rest[index + 1]
  }

  return undefined
}

/** `parallel` runs its command once for each argument, read from the line or its input. */
function parallelScripts(rest: string[]): string[] {
  return scriptsFrom(rest, (start) => {
    const marker = rest.findIndex((word, index) => index >= start && /^:{3,4}\+?$/u.test(word))
    const template = rest.slice(start, marker === -1 ? rest.length : marker).join(' ')
    const given =
      marker === -1 ? [] : rest.slice(marker + 1).filter((word) => !/^:{3,4}\+?$/u.test(word))
    const fromInput = marker === -1 || rest.some((word) => /^::::\+?$/u.test(word))
    const args = [...given, ...(fromInput ? [VARIABLE] : [])]

    return args.map((arg) =>
      template.includes('{}')
        ? template.split('{}').join(joined([arg]))
        : `${template} ${joined([arg])}`,
    )
  })
}

/** The commands `find` runs on what it finds, each up to its `;` or `+`. */
function findScripts(rest: string[]): string[] {
  const scripts: string[] = []

  for (const [index, word] of rest.entries()) {
    if (!/^-(?:exec|execdir|ok|okdir)$/u.test(word)) continue
    const end = rest.findIndex((next, at) => at > index && (next === ';' || next === '+'))

    scripts.push(joined(rest.slice(index + 1, end === -1 ? rest.length : end)))
  }

  return scripts
}

const GIT_VALUE = /^(?:-[cC]|--(?:git-dir|work-tree|namespace|exec-path|super-prefix|config-env))$/u

/**
 * What `git -c alias.<name>=<command> <name>` runs: a git command, or a shell one after `!`.
 * `--config-env` takes the command from a variable, which nobody can read here.
 */
function aliasScripts(rest: string[]): string[] {
  let at = 0
  const aliases = new Map<string, string>()

  while (rest[at]?.startsWith('-')) {
    const option = rest[at] ?? ''
    const attached = option.startsWith('--config-env=')
    const pair = attached ? option.slice(option.indexOf('=') + 1) : (rest[at + 1] ?? '')
    const [, name, value] = /^alias\.([^=]+)=(.*)$/isu.exec(pair) ?? []

    if (name && value !== undefined && /^(?:-c$|--config-env)/u.test(option))
      aliases.set(name.toLowerCase(), option === '-c' ? value : VARIABLE)
    at += GIT_VALUE.test(rest[at] ?? '') ? 2 : 1
  }
  const alias = aliases.get((rest[at] ?? '').toLowerCase())

  if (alias === undefined) return []
  if (unreadable(alias)) return [VARIABLE]
  const given = joined(rest.slice(at + 1))

  return [
    alias.startsWith('!')
      ? `${alias.slice(1)} ${given}`
      : `git ${joined(rest.slice(0, at))} ${alias} ${given}`,
  ]
}

/** The text a launcher at `at` hands its program to run as a command line. */
export function launchedScripts(words: string[], at: number): string[] {
  const name = program(words[at] ?? '')
  const rest = words.slice(at + 1)
  const joinedRest = () => scriptsFrom(rest, (start) => [rest.slice(start).join(' ')])

  if (name === 'watch') return joinedRest()
  if (
    name === 'sudo' &&
    rest.some(
      (word) =>
        /^--(?:shell|login)$/u.test(word) || shortOption(word, 's') || shortOption(word, 'i'),
    )
  )
    return joinedRest()
  if (name === 'script' || name === 'flock') {
    const script = optionValue(rest, /^(?:-c|--command=?)(.*)$/su)

    return script === undefined ? [] : [script]
  }
  if (name === 'env') {
    const split = rest.findIndex(
      (word) =>
        word.startsWith('--split-string') || (/^-[a-zA-Z]+/u.exec(word)?.[0] ?? '').includes('S'),
    )
    const word = rest[split] ?? ''
    const inline = word.startsWith('--')
      ? word.slice(word.indexOf('=') + 1 || word.length)
      : word.slice(word.indexOf('S') + 1)
    const value = inline || rest[split + 1]

    return split === -1 || value === undefined
      ? []
      : [`${value} ${joined(rest.slice(split + (inline ? 1 : 2)))}`]
  }
  if (name === 'git') return aliasScripts(rest)
  if (name === 'parallel') return parallelScripts(rest)
  if (name === 'find') return findScripts(rest)
  if (name === 'alias')
    return rest
      .filter((word) => word.includes('='))
      .map((word) => `${word.slice(word.indexOf('=') + 1)} ${VARIABLE}`)
  if (name === 'trap') return rest.filter((word) => !word.startsWith('-')).slice(0, 1)

  return []
}

/** Code the shell keeps to run at each prompt, set anywhere in a command: `export PS1='$(…)'`. */
const PROMPTS = new Set([
  'PROMPT_COMMAND',
  'PS0',
  'PS1',
  'PS2',
  'PS3',
  'PS4',
  'PROMPT',
  'RPROMPT',
  'RPS1',
])

/** A git alias set through the environment: what it runs cannot be followed. */
const GIT_ALIAS = /^GIT_CONFIG_(?:KEY_\d+=alias\.|PARAMETERS=.*alias\.)/isu
const GIT_KEY = /^GIT_CONFIG_KEY_\d+=/u

export function promptScripts(words: string[]): string[] {
  return words.flatMap((word) => {
    if (GIT_ALIAS.test(word) || (GIT_KEY.test(word) && unreadable(word))) return [VARIABLE]
    const at = word.indexOf('=')

    return at > 0 && PROMPTS.has(word.slice(0, at)) ? [word.slice(at + 1)] : []
  })
}
