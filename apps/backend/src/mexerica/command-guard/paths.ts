// Whether a path is the whole of something nobody deletes by accident: the root, a folder
// right under it, a system folder, or a whole home. A project folder anywhere, even by its
// absolute path, is not. `.`, `..` and `~` are resolved first, from the working folder when known.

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
const HOME_PARENTS = new Set(['home', 'users'])
const WINDOWS_SYSTEM = /^(?:windows|users|program files(?: \(x86\))?|programdata)$/iu
const GLOB = /[*?[]/u

/** A home whose own path is not known: deep like `/home/ana` or `/Users/ana`. */
const HOME = '/home/~'

/** The parts of a path without `.`, with each `..` taking the part before it. */
function resolved(parts: string[]): string[] {
  const kept: string[] = []

  for (const part of parts) {
    if (part === '..') kept.pop()
    else if (part !== '' && part !== '.') kept.push(part)
  }

  return kept
}

/** The absolute path a word names; null for a relative one when the folder it is in is not known. */
export function absolutePath(word: string, cwd?: string | null): string | null {
  let path = word.replace(/^\$\{?HOME\}?(?=\/|$)/u, '~')

  if (/^~(?=\/|$)/u.test(path)) path = HOME + path.slice(1)
  else if (path.startsWith('~')) path = `/home/${path.slice(1)}`
  if (!path.startsWith('/')) {
    if (typeof cwd !== 'string') return null
    path = `${cwd}/${path}`
  }

  return `/${resolved(path.split('/')).join('/')}`
}

/** Every file of the folder a relative word starts from, or one above it: `*`, `.`, `..`. */
export function wholeFolder(word: string): boolean {
  if (/^[/~$]|^[a-z]:/iu.test(word)) return false
  const parts = word.split(/[\\/]/u).filter((part) => part !== '' && part !== '.')

  if (parts.at(-1) === '*') parts.pop()

  return parts.length === 0 || parts[0] === '..'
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

export function isCriticalPath(word: string, cwd?: string | null): boolean {
  if (windowsCritical(word)) return true
  const path = absolutePath(word, cwd)

  if (path === null) return false
  const parts = path.split('/').filter(Boolean)

  if (parts.at(-1) === '*') parts.pop()
  if (parts.length <= 1) return true
  if (parts.length !== 2) return false
  const parent = (parts[0] ?? '').toLowerCase()

  return SYSTEM_PARENTS.has(parent) || HOME_PARENTS.has(parent) || GLOB.test(parent)
}
