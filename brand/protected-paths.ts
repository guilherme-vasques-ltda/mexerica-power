import { lstatSync, readlinkSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

function stripWindowsPrefix(value: string): string {
  if (value.slice(0, 8).toUpperCase() === '\\\\?\\UNC\\') return `\\\\${value.slice(8)}`
  if (value.startsWith('\\\\.\\') || value.startsWith('\\??\\'))
    throw new Error('Cannot verify a Windows device path')
  if (!value.startsWith('\\\\?\\')) return value
  if (!/^[a-z]:[/\\]/iu.test(value.slice(4))) throw new Error('Cannot verify a Windows device path')

  return value.slice(4)
}

export function withinProtectedPath(platform: NodeJS.Platform, at: string, root: string): boolean {
  const key = (value: string) => {
    if (platform === 'win32')
      return path.win32
        .normalize(stripWindowsPrefix(value))
        .split('\\')
        .map((part) => part.replace(/[ .]+$/u, '').toLowerCase())
        .join('/')
    if (platform === 'darwin') return value.toLowerCase()

    return value
  }
  const candidate = key(at)
  const base = key(root)

  return candidate === base || candidate.startsWith(`${base}/`)
}

function officialRoots(home: string, env: NodeJS.ProcessEnv): string[] {
  const under = (base: string, ...parts: string[]) => parts.map((part) => path.join(base, part))
  const envUnder = (key: string, ...parts: string[]) => {
    const base = env[key]

    return base && path.isAbsolute(base) ? under(base, ...parts) : []
  }
  const roots = under(home, '.nuphos', '.config/nuphos', '.local/share/nuphos', '.cache/nuphos')

  if (process.platform === 'win32')
    return [
      ...roots,
      ...under(
        home,
        'AppData/Roaming/Nuphos',
        'AppData/Roaming/k8s-gui',
        'AppData/Local/Nuphos',
        'AppData/Local/Programs/Nuphos',
      ),
      ...envUnder('APPDATA', 'Nuphos', 'k8s-gui'),
      ...envUnder('LOCALAPPDATA', 'Nuphos', 'Programs/Nuphos'),
      ...envUnder('ProgramFiles', 'Nuphos'),
      ...envUnder('ProgramFiles(x86)', 'Nuphos'),
    ]

  return [
    ...roots,
    ...under(home, '.config/Nuphos', '.config/k8s-gui'),
    ...envUnder('XDG_CONFIG_HOME', 'Nuphos', 'nuphos', 'k8s-gui'),
    ...envUnder('XDG_DATA_HOME', 'nuphos'),
    ...envUnder('XDG_CACHE_HOME', 'nuphos'),
    ...(process.platform === 'darwin'
      ? [
          ...under(
            home,
            'Library/Application Support/Nuphos',
            'Library/Application Support/k8s-gui',
            'Applications/Nuphos.app',
          ),
          '/Applications/Nuphos.app',
        ]
      : ['/opt/Nuphos', '/opt/nuphos']),
  ]
}

function physicalPath(value: string, check: (at: string) => void): string {
  const windows = process.platform === 'win32'
  const ordinary = (at: string) => (windows ? stripWindowsPrefix(at.replaceAll('/', '\\')) : at)
  const raw = ordinary(value)
  const root = path.parse(raw).root
  let target = path.isAbsolute(raw)
    ? windows && root.length === 1
      ? `${path.parse(process.cwd()).root}${raw.slice(1)}`
      : raw
    : `${process.cwd()}${path.sep}${raw}`

  for (let links = 0; links <= 40; links += 1) {
    check(path.resolve(target))
    let at = path.parse(target).root
    const parts = target
      .slice(at.length)
      .split(windows ? /[/\\]/u : '/')
      .filter(Boolean)
    let redirected = false

    for (const [index, part] of parts.entries()) {
      if (part === '..') {
        at = path.dirname(at)
        check(at)
      }
      if (part === '.' || part === '..') continue
      const next = path.join(at, part)

      check(next)
      const stat = lstatSync(next, { throwIfNoEntry: false })

      if (!stat) {
        const remaining = parts.slice(index + 1)

        if (remaining.includes('..')) throw new Error('Cannot traverse a missing directory')
        const missing = path.join(next, ...remaining)

        check(missing)

        return missing
      }
      if (stat.isSymbolicLink()) {
        const link = ordinary(readlinkSync(next))
        const prefix = path.isAbsolute(link) ? link : `${at}${path.sep}${link}`

        target = [prefix, ...parts.slice(index + 1)].join(path.sep)
        redirected = true
        break
      }
      at = windows ? ordinary(realpathSync.native(next)) : next
      check(at)
    }
    if (!redirected) return at
  }
  throw new Error('Too many links in the path')
}

export function mexericaPath(at: string, setting: string): string {
  const roots = officialRoots(homedir(), process.env).map((root) => path.resolve(root))
  const denied = (candidate: string) =>
    roots.some((root) => withinProtectedPath(process.platform, candidate, root))
  const error = () => new Error(`${setting} must not point into a Nuphos installation`)
  const resolved = physicalPath(at, (candidate) => {
    if (denied(candidate)) throw error()
  })

  for (const root of roots) {
    let physical

    try {
      physical = physicalPath(root, () => undefined)
    } catch {
      continue
    }
    if (withinProtectedPath(process.platform, resolved, physical)) throw error()
  }

  return resolved
}
