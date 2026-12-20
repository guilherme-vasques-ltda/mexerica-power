// Whether a path is the whole of something nobody deletes by accident: the root, a folder
// right under it, a system folder, or a whole home. A project folder anywhere, even by its
// absolute path, is not.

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

/** The path without trailing slashes, `/.` or `/*`, with `$HOME` read as `~`. */
function trimmed(path: string): string {
  let current = path.replace(/^\$\{?HOME\}?(?=[\\/]|$)/u, '~')
  let previous = ''

  while (current !== previous) {
    previous = current
    current = current.replace(/[\\/][*.]?$/u, '')
  }

  return current
}

function windowsCritical(path: string): boolean {
  const match = /^([a-z]):(.*)$/iu.exec(trimmed(path))

  if (!match) return false
  const rest = (match[2] ?? '').replace(/^[\\/]/u, '').split(/[\\/]/u)

  if (rest.length === 1 && (rest[0] === '' || rest[0] === '*')) return true
  if (!WINDOWS_SYSTEM.test(rest[0] ?? '')) return false

  return rest.length === 1 || (rest.length === 2 && /^users$/iu.test(rest[0] ?? ''))
}

export function isCriticalPath(path: string): boolean {
  if (windowsCritical(path)) return true
  const plain = trimmed(path)

  if (plain === '~' || /^~[^/]*$/u.test(plain)) return true
  if (plain === '' || plain === '*') return path.startsWith('/')
  if (!plain.startsWith('/')) return false
  const parts = plain.slice(1).split('/')

  if (parts.length === 1) return true
  if (parts.length !== 2) return false
  const parent = (parts[0] ?? '').toLowerCase()

  return SYSTEM_PARENTS.has(parent) || HOME_PARENTS.has(parent)
}
