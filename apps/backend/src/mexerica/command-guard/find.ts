// `find` deleting, or running a command on, everything it finds under a system or home
// folder. A name test that picks some files (`-name '*.pyc'`) narrows it, unless an `-o` or a
// `!` widens it again.
import { CREDENTIAL_TARGET, UNREADABLE_TARGET, credentialTarget, criticalTarget } from './paths'
import { TEMPORARY } from './shell-expansions'
import { program } from './words'

const FIND_ACTIONS = /^-(?:delete|exec|execdir|ok|okdir)$/u
const FIND_NAMES = /^-i?(?:name|path|wholename|regex)$/u
const FIND_WIDENING = new Set(['-o', '-or', '!', '-not', ','])

/** A name test that picks some files, not all: `*.pyc`, not `*`, `*.*` or `[a-z]*`. */
function picks(pattern: string | undefined): boolean {
  let inClass = false

  for (const char of pattern ?? '') {
    if (char === '[') inClass = true
    else if (char === ']') inClass = false
    else if (!inClass && /[a-z0-9_]/iu.test(char)) return true
  }

  return false
}

export function findsEverything(words: string[], at: number, { cwd }: { cwd: string }) {
  if (program(words[at] ?? '') !== 'find') return null
  const rest = words.slice(at + 1)
  const action = rest.findIndex((word) => FIND_ACTIONS.test(word))

  if (action === -1) return null
  let from = 0

  while (/^-(?:[HLP]+|O\d|D)$/u.test(rest[from] ?? '')) from += rest[from] === '-D' ? 2 : 1
  const end = rest.findIndex((word, index) => index >= from && /^[-(!]/u.test(word))
  const paths = rest.slice(from, end === -1 ? rest.length : end)
  const targets = paths.length > 0 ? paths : ['.']

  if (credentialTarget(targets, cwd)) return CREDENTIAL_TARGET
  const narrowed =
    !rest.some((word) => FIND_WIDENING.has(word)) &&
    rest.slice(0, action).some((word, index) => FIND_NAMES.test(word) && picks(rest[index + 1]))

  if (narrowed) return null

  // Without its path, `find` starts from the working folder.
  return targets.includes(TEMPORARY)
    ? UNREADABLE_TARGET
    : criticalTarget(targets, cwd, 'acts on everything under a system or home folder')
}
