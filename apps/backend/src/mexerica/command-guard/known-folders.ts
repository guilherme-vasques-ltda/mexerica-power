// The variables a line may use for a folder that is safe to read by name: the temporary folder,
// one the same line just made with `mktemp`, and the working folder. A name the line itself
// sets in any other way, or may set through a file or `eval`, stays unreadable.
import { TEMPORARY, WORKING } from './shell-expansions'

import type { KnownFolders } from './shell-expansions'

const TEMPORARY_NAMES = ['TMPDIR', 'TMP', 'TEMP', 'RUNNER_TEMP']
/** `$NAME`, `${NAME}` and `${NAME:-/tmp}` only read the variable. */
const READS = /\$(?:\{\w+(?::?-\/tmp\/?)?\}|\w+)/gu
const SETS_UNSEEN = /\b(?:source|eval) |(?:^|[;&|({\n]|\b(?:then|do|else)) ?\. /u
const REDEFINES_PWD = /\bpwd ?\( ?\)|\b(?:function|alias) pwd\b/u
/** A name built from another variable: `${n}DIR=/x`, `read ${n}DIR`, `export $pair`. */
const BUILT_NAME = /(?:^|[ ;&|(\n])\w*\$[\w{}]+\+?=/u
const READS_INTO = /\b(?:read|mapfile|readarray|getopts|unset|wait -p|printf -v)\b[^;&|\n]*\$/u
const DECLARES = /\b(?:export|declare|typeset|local|readonly) (?:[^;&|\n]* )?\w*\$/u
/** A variable that stands for another one: `declare -n r=...`, `${!r:=/x}`. */
const REFERS = /\b(?:declare|typeset|local) (?:[^;&|\n]* )?[-+]\w*n|\$\{!/u
const HIDES_A_NAME = [BUILT_NAME, READS_INTO, DECLARES, REFERS]
/** `mktemp` may be another program: a function, an alias, or one found through a new `PATH`. */
const REPLACES_MKTEMP = /\bmktemp ?\( ?\)|\b(?:function|alias|hash|enable) |\bPATH\+?=/u
const MADE = /^(?:(?:export|local|readonly) )?([A-Za-z_]\w*)=\$\( ?mktemp\b[^()`|&]*\)$/u

/** The line without quotes, each run of blanks as one, so a name reads the same however written. */
const plain = (line: string) => line.replace(/["'\\]/gu, '').replace(/[ \t\r]+/gu, ' ')

export function knownFolders(line: string): KnownFolders {
  const text = plain(line)
  const known = new Map<string, string>()

  // What a substitution prints is a value, whatever it is made of.
  const outer = text.replace(/\$\([^()]*\)/gu, '$_')

  if (SETS_UNSEEN.test(text) || HIDES_A_NAME.some((hides) => hides.test(outer))) return known
  const names = (name: string, where: string) => new RegExp(`\\b${name}\\b`, 'u').test(where)
  const sets = (name: string, where: string) => names(name, where.replace(READS, ' '))

  for (const name of TEMPORARY_NAMES) if (!sets(name, text)) known.set(name, TEMPORARY)
  if (!sets('PWD', text)) known.set('PWD', WORKING)
  if (!REDEFINES_PWD.test(text)) known.set('$(pwd)', WORKING)
  if (REPLACES_MKTEMP.test(text)) return known
  const steps = text.split(/;|&&|\|\||\n/u)

  for (const [at, step] of steps.entries()) {
    const name = MADE.exec(step.trim())?.[1]

    if (name === undefined) continue
    if (names(name, steps.slice(0, at).join('\n'))) continue
    if (!sets(name, steps.slice(at + 1).join('\n'))) known.set(name, TEMPORARY)
  }

  return known
}
