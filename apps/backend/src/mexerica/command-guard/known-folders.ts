// The variables a line may use for a folder that is safe to read by name: the temporary folder,
// one the same line just made with `mktemp`, and the working folder. A name the line itself
// sets in any other way, or may set through a file or `eval`, stays unreadable.
import { TEMPORARY, WORKING } from './shell-expansions'

import type { KnownFolders } from './shell-expansions'

const TEMPORARY_NAMES = ['TMPDIR', 'TMP', 'TEMP', 'RUNNER_TEMP']
/** `$NAME`, `${NAME}` and `${NAME:-/tmp}` only read the variable. */
const READS = /\$(?:\{\w+(?::?-\/tmp\/?)?\}|\w+)/gu
const SETS_UNSEEN = /(?:^|[\s;&|(])(?:source|eval)\s|(?:^|[;&|(\n])\s*\.\s/u
const REDEFINES_PWD = /\bpwd\s*\(\s*\)|\b(?:function|alias)\s+pwd\b/u
const MADE =
  /(?:^|;|&&|\n)\s*(?:(?:export|local|readonly)\s+)?([A-Za-z_]\w*)=\$\(\s*mktemp(?:\s+[\w./=:${}-]+)*\s*\)(?=\s*(?:;|&&|\|\||\n|$))/gu

export function knownFolders(line: string): KnownFolders {
  const text = line.replace(/["'\\]/gu, '')
  const known = new Map<string, string>()

  if (SETS_UNSEEN.test(text)) return known
  const mentions = (name: string, where: string) =>
    new RegExp(`\\b${name}\\b`, 'u').test(where.replace(READS, ' '))

  for (const name of TEMPORARY_NAMES) if (!mentions(name, text)) known.set(name, TEMPORARY)
  if (!mentions('PWD', text)) known.set('PWD', WORKING)
  if (!REDEFINES_PWD.test(text)) known.set('$(pwd)', WORKING)
  for (const made of text.matchAll(MADE)) {
    const name = made[1] ?? ''
    const before = text.slice(0, made.index)
    const after = text.slice(made.index + made[0].length)

    if (!new RegExp(`\\b${name}\\b`, 'u').test(before) && !mentions(name, after))
      known.set(name, TEMPORARY)
  }

  return known
}
