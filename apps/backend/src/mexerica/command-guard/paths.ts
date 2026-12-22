// Whether a path is the whole of something nobody deletes by accident: the root, a folder
// right under it, a system folder, or a whole home. A project folder anywhere, even by its
// absolute path, is not. `.`, `..` and `~` are resolved first, from the working folder. A
// working folder nobody confirmed may be the root or a home, so from there a relative path
// counts when it would be one of those from either: `*`, `..`, `etc`, `usr/local`.
import { TEMPORARY, unreadable } from './shell-expansions'

const SYSTEM_PARENTS = new Set([
  'bin',
  'boot',
  'etc',
  'lib',
  'library',
  'opt',
  'private',
  'sbin',
  'system',
  'usr',
  'var',
])
/** Emptying these loses nothing meant to last. */
const TEMPORARY_FOLDERS = new Set(['tmp', 'var/tmp', 'private/tmp'])
const HOME_PARENTS = new Set(['home', 'users'])
const PROTECTED_CREDENTIAL_SUBPATHS = ['.ssh', '.gnupg', '.aws', '.kube', '.docker']
/** Folders right under the root, by name, that a relative path may reach from an unknown folder. */
const ROOT_NAMES = [
  ...SYSTEM_PARENTS,
  ...HOME_PARENTS,
  'root',
  'dev',
  'mnt',
  'media',
  'srv',
  'snap',
  'nix',
  'lib32',
  'lib64',
  'libx32',
  'applications',
  'volumes',
]
const WINDOWS_SYSTEM = /^(?:windows|users|program files(?: \(x86\))?|programdata)$/iu
const GLOB = /[*?[]/u
const RANGE = /^-?\w+\.\.-?\w+(?:\.\.-?\d+)?$/u
const BRACED_KEPT = 64

/** A home whose own path is not known: deep like `/home/ana` or `/Users/ana`. */
const HOME = '/home/~'

/** The working folder when nobody confirmed it: it may be the root, a home or anywhere else. */
export const UNKNOWN_FOLDER = '\u0003'

export const UNREADABLE_TARGET = 'acts on a target that cannot be read before it runs'

/** The parts of a path without `.`, with each `..` taking the part before it. */
function resolved(parts: string[]): string[] {
  const kept: string[] = []

  for (const part of parts) {
    if (part === '..') kept.pop()
    else if (part !== '' && part !== '.') kept.push(part)
  }

  return kept
}

/** The absolute path a word names, from the working folder; above an unknown folder is the root. */
export function absolutePath(word: string, cwd: string = UNKNOWN_FOLDER): string {
  let path = word.replace(/\\/gu, '/').replace(/^\$\{?HOME\}?(?=\/|$)/u, '~')

  if (/^~(?=\/|$)/u.test(path)) path = HOME + path.slice(1)
  else if (path.startsWith('~')) path = `/home/${path.slice(1)}`
  if (!path.startsWith('/')) path = `${cwd}/${path}`

  return `/${resolved(path.split('/')).join('/')}`
}

/** The folder a word names for the shell to move to; unknown when it cannot be read. */
export function folderOf(word: string, cwd: string): string {
  if (unreadable(word)) return UNKNOWN_FOLDER
  if (/^[a-z]:/iu.test(word) && !isCredentialPath(word, cwd)) return UNKNOWN_FOLDER

  return absolutePath(credentialProfile(word), cwd)
}

/** Whether a glob like `e*` or `[eu]*` may name one of these folders. */
function mayName(part: string, names: readonly string[]): boolean {
  const lower = part.toLowerCase()

  if (!GLOB.test(lower)) return names.includes(lower)
  const pattern = lower
    .replace(/[.+^${}()|\\]/gu, '\\$&')
    .replace(/\*/gu, '.*')
    .replace(/\?/gu, '.')
    .replace(/\[!/gu, '[^')

  try {
    const glob = new RegExp(`^${pattern}$`, 'u')

    return names.some((name) => glob.test(name))
  } catch {
    return true
  }
}

/** The words a shell makes of one with braces: `{a,b}c` is `ac bc`; null for a range or too many. */
export function braced(word: string): string[] | null {
  for (let open = word.indexOf('{'); open !== -1; open = word.indexOf('{', open + 1)) {
    let depth = 0
    const commas: number[] = []
    let close = -1

    for (let at = open; at < word.length && close === -1; at += 1) {
      if (word[at] === '{') depth += 1
      else if (word[at] === '}' && --depth === 0) close = at
      else if (word[at] === ',' && depth === 1) commas.push(at)
    }
    if (close === -1) return [word]
    const inside = word.slice(open + 1, close)

    if (commas.length === 0) {
      if (RANGE.test(inside)) return null
      continue
    }
    const bounds = [open, ...commas, close]
    const words: string[] = []

    for (let part = 0; part < bounds.length - 1; part += 1) {
      const choice = word.slice((bounds[part] ?? open) + 1, bounds[part + 1] ?? close)
      const more = braced(word.slice(0, open) + choice + word.slice(close + 1))

      if (more === null) return null
      words.push(...more)
      if (words.length > BRACED_KEPT) return null
    }

    return words
  }

  return [word]
}

function windowsCritical(path: string): boolean {
  const match = /^([a-z]):(.*)$/iu.exec(path)

  if (!match) return false
  const rest = resolved((match[2] ?? '').split(/[\\/]/u))

  if (rest.at(-1) === '*') rest.pop()
  if (rest.length === 0) return true
  if (!WINDOWS_SYSTEM.test(rest[0] ?? '')) return false

  return rest.length === 1 || (rest.length === 2 && /^users$/iu.test(rest[0] ?? ''))
}

function credentialProfile(word: string): string {
  return word
    .replace(/\\/gu, '/')
    .replace(/^(?:%USERPROFILE%|\$env:USERPROFILE)(?=\/|$)/iu, '~')
    .replace(/^([a-z]):(?=\/)/iu, '/$1:')
}

function isCredentialPath(word: string, cwd: string): boolean {
  const parts = absolutePath(credentialProfile(word), credentialProfile(cwd)).split('/').slice(1)
  const [root = '', user = ''] = parts
  const names = PROTECTED_CREDENTIAL_SUBPATHS

  if (root === UNKNOWN_FOLDER || root.toLowerCase() === 'root') return mayName(user, names)
  if (/^[a-z]:$/iu.test(root)) {
    if (!mayName(user, ['users'])) return false

    return mayName(parts[3] ?? '', names)
  }

  return mayName(root, [...HOME_PARENTS]) && mayName(parts[2] ?? '', names)
}

export const CREDENTIAL_TARGET = 'changes a protected credential folder'

export function credentialTarget(paths: string[], cwd: string): boolean {
  return paths.some((path) =>
    (braced(path) ?? [path]).some((candidate) => isCredentialPath(candidate, cwd)),
  )
}

export function isCriticalPath(word: string, cwd?: string): boolean {
  if (windowsCritical(word)) return true
  if (cwd && /^\/[a-z]:\//iu.test(cwd) && isCriticalPath(word, UNKNOWN_FOLDER)) return true
  const parts = absolutePath(word, cwd).split('/').filter(Boolean)

  if (parts.at(-1) === '*') parts.pop()
  if (parts[0] === UNKNOWN_FOLDER) {
    const rest = parts.slice(1)

    return rest.length === 0 || (rest.length <= 2 && mayName(rest[0] ?? '', ROOT_NAMES))
  }
  if (TEMPORARY_FOLDERS.has(parts.join('/'))) return false
  if (parts.length <= 1) return true
  if (parts.length !== 2) return false
  const parent = (parts[0] ?? '').toLowerCase()

  return SYSTEM_PARENTS.has(parent) || HOME_PARENTS.has(parent) || GLOB.test(parent)
}

/**
 * A temporary folder by variable: the whole of it is safe, and nothing when it is not set.
 * What is under it is read as under an unknown folder, since an unset one leaves `/etc` of
 * `$TMPDIR/etc`.
 */
function temporary(word: string): string {
  if (word === TEMPORARY) return '/tmp'

  return word.startsWith(`${TEMPORARY}/`) ? `/${UNKNOWN_FOLDER}${word.slice(1)}` : word
}

/** The reason when one of these paths is critical, or cannot be read, from the working folder. */
export function criticalTarget(given: string[], cwd: string, reason: string): string | null {
  const paths = given.map(temporary)
  const words = paths.map(braced)

  if (paths.some(unreadable) || words.includes(null)) return UNREADABLE_TARGET

  return words.flat().some((path) => path !== null && isCriticalPath(path, cwd)) ? reason : null
}
