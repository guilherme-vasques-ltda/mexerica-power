// The commands among another program's arguments, as words or as one quoted line. They are
// read like any command, in a folder nobody confirmed. Programs known to take their words as
// text are left out.
import { programs } from './launchers'
import { UNKNOWN_FOLDER } from './paths'
import { READINGS, shellWords } from './shell-words'
import { joined, program } from './words'

const DATA = new Set([
  ...['echo', 'printf', 'grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack', 'git', 'gh'],
  ...['man', 'which', 'type', 'whereis', 'locate', 'apropos', 'whatis'],
])
const GUARDED = new Set([
  ...['rm', 'remove-item', 'ri', 'rd', 'rmdir', 'del', 'erase', 'chmod', 'chown', 'chgrp', 'find'],
  ...['mkfs', 'wipefs', 'dd', 'shred', 'diskutil', 'format', 'git', 'gh', 'aws', 'gcloud', 'az'],
  ...['terraform', 'tofu', 'kubectl', 'dropdb', 'psql', 'mysql', 'mariadb', 'mongosh', 'mongo'],
  ...['sqlite3', 'sqlcmd', 'cockroach', 'clickhouse-client', 'duckdb', 'sh', 'bash', 'zsh', 'dash'],
  ...['ksh', 'mksh', 'ash', 'fish', 'pwsh', 'powershell', 'cmd', 'eval', 'su', 'ssh', 'perl'],
  ...['ruby', 'node', 'php', 'deno', 'bun'],
])
const PYTHON = /^python[\d.]*$/u
const guarded = (name: string) => GUARDED.has(name) || name.startsWith('mkfs.') || PYTHON.test(name)
const INTERPRETERS = new Set(['perl', 'ruby', 'node', 'php', 'deno', 'bun'])

export const SHELL_NAMES = /^(?:sh|bash|zsh|dash|ksh|mksh|ash|fish|pwsh|powershell)$/u
/** A program named bare or from a system folder, not a file that happens to share its name. */
const NAMED = /^(?:[^\\/]*|(?:\/usr(?:\/local)?)?\/s?bin\/[^/]+)$/u

/** A command whose words are only text to it. */
const takesText = (words: string[], at: number) => {
  const name = program(words[at] ?? '')

  return DATA.has(name) && !(name === 'gh' && words.includes('ssh'))
}

/** The places a program may start among the words handed to another one, which starts at `at`. */
export function wrappedPlaces(words: string[], at: number): number[] {
  if (takesText(words, at)) return []

  return words.flatMap((word, index) =>
    index > at && NAMED.test(word) && guarded(program(word)) ? [index] : [],
  )
}

const startsGuarded = (line: string) =>
  READINGS.some((reading) =>
    shellWords(line, reading).commands.some(({ words }) =>
      programs(words, UNKNOWN_FOLDER).some((start) =>
        guarded(program(start.words[start.at] ?? '')),
      ),
    ),
  )

/** The quoted lines among a program's words, also as the value of `--option=`. */
export function wrappedLines(words: string[], at: number): string[] {
  const name = program(words[at] ?? '')

  // An interpreter's code is its own language, read with it.
  if (takesText(words, at) || INTERPRETERS.has(name) || PYTHON.test(name)) return []

  return words
    .slice(at + 1)
    .map((word) => word.replace(/^--?[\w-]+=/u, ''))
    .filter((line) => /\s/u.test(line.trim()) && startsGuarded(line))
    .map((line) => (line.startsWith('-') ? joined([line]) : line))
}
