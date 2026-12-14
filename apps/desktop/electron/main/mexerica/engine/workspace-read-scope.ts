import { constants } from 'node:fs'
import fs from 'node:fs/promises'

import type { BigIntStats } from 'node:fs'
import type { FileHandle } from 'node:fs/promises'

const procFds = '/proc/self/fd'
const linuxPathOnly = 0x200000
const localFilesystems = new Set([0xef53, 0x58465342, 0x9123683e, 0x01021994])

const privateNames = new Set([
  '.aws',
  '.azure',
  '.claude',
  '.codex',
  '.config',
  '.docker',
  '.gemini',
  '.git',
  '.git-credentials',
  '.gnupg',
  '.kube',
  '.mcp.json',
  '.mozilla',
  '.netrc',
  '.npmrc',
  '.nssdb',
  '.password-store',
  '.pi',
  '.pki',
  '.pypirc',
  '.ssh',
  '.var',
  '_netrc',
  'auth.json',
  'bravesoftware',
  'chromium',
  'firefox',
  'gcloud',
  'google chrome',
  'k8s-gui',
  'keychain',
  'keychains',
  'keyring',
  'keyrings',
  'opera',
  'opera software',
  'safari',
  'vivaldi',
])
const privatePrefix = [
  /^\.(?:mexerica|nuphos|env)(?:$|[.-])/u,
  /^(?:mexerica|nuphos)(?:$|\.app$|[ .-]dev(?:$|[ .-]))/u,
  /^(?:google-chrome|microsoft-edge)(?:$|-)/u,
  /^\.?(?:credentials|secrets?)(?:$|\.)/u,
  /^id_(?:rsa|ed25519|ecdsa|dsa)(?:$|[._])/u,
]
const keyExtension = /\.(?:pem|key|pfx|p12|kdbx|keychain|keychain-db)$/u
const windowsDevice = /^(?:con|prn|aux|nul|com\d|lpt\d|clock\$|conin\$|conout\$)(?: *\.|$)/u
const reservedRootDirectories = new Set(['dev', 'etc', 'proc', 'run', 'sys'])

export function refuse(): never {
  throw new Error('WORKSPACE_READ_REFUSED')
}

export function safeName(name: string) {
  const normalized = name.normalize('NFKC').toLowerCase()

  return (
    name.length > 0 &&
    Buffer.byteLength(name) <= 255 &&
    !/[\\/:*?"<>|~\p{C}\ufffd]/u.test(normalized) &&
    !/[. ]$/u.test(normalized) &&
    !windowsDevice.test(normalized) &&
    !privateNames.has(normalized) &&
    !privatePrefix.some((pattern) => pattern.test(normalized)) &&
    !keyExtension.test(normalized)
  )
}

export function scopeParts(value: string, absolute: boolean) {
  if (value.length > 1_024 || Buffer.byteLength(value) > 1_024) return refuse()
  if (!absolute && value === '.') return []
  if (value.startsWith('/') !== absolute) return refuse()
  const parts = (absolute ? value.slice(1) : value).split('/')

  if (parts.length > 20 || parts.some((name) => !safeName(name))) return refuse()
  if (absolute && reservedRootDirectories.has(parts[0])) return refuse()

  return parts
}

type Pinned = {
  handle: FileHandle
  stat: BigIntStats
  path: string
  parent: Pinned | null
  source: string
  mount: string
  ancestor: boolean
}

function same(snapshot: BigIntStats, current: BigIntStats, ancestor = false) {
  if (
    snapshot.dev !== current.dev ||
    snapshot.ino !== current.ino ||
    snapshot.mode !== current.mode ||
    snapshot.uid !== current.uid ||
    snapshot.gid !== current.gid
  )
    return false
  if (ancestor) return snapshot.isDirectory()

  return (
    snapshot.nlink === current.nlink &&
    snapshot.size === current.size &&
    snapshot.ctimeNs === current.ctimeNs &&
    snapshot.mtimeNs === current.mtimeNs
  )
}

function allowed(stat: BigIntStats) {
  return stat.isDirectory() || (stat.isFile() && stat.nlink === 1n)
}

function descriptor(handle: FileHandle) {
  return `${procFds}/${String(handle.fd)}`
}

async function mountId(handle: FileHandle) {
  const info = await fs.readFile(`/proc/self/fdinfo/${String(handle.fd)}`, 'utf8')

  return /^mnt_id:\s*(\d+)$/m.exec(info)?.[1] ?? refuse()
}

async function verifyCurrent(node: Pinned) {
  if (
    (await fs.readlink(descriptor(node.handle))) !== node.path ||
    !same(node.stat, await fs.lstat(node.source, { bigint: true }), node.ancestor)
  )
    refuse()
}

async function verifyChain(node: Pinned) {
  for (let current: Pinned | null = node; current; current = current.parent) {
    await verifyCurrent(current)
  }
}

async function pin(
  parent: Pinned | null,
  name: string,
  scanning: boolean,
  selected?: string,
  ancestor = false,
): Promise<Pinned | null> {
  const base = selected ? `${procFds}/4/.` : '/'
  const source = parent ? `${descriptor(parent.handle)}/${name}` : base
  const prefix = parent?.path === '/' ? '' : parent?.path
  const path = parent ? `${prefix ?? ''}/${name}` : (selected ?? '/')
  const before = await fs.lstat(source, { bigint: true })

  if (!allowed(before)) return scanning ? null : refuse()
  const handle = await fs.open(source, linuxPathOnly | constants.O_NOFOLLOW)

  try {
    const stat = await handle.stat({ bigint: true })

    if (!same(before, stat, ancestor) || !allowed(stat)) return refuse()
    const mount = await mountId(handle)

    if (parent && (mount !== parent.mount || stat.dev !== parent.stat.dev)) return refuse()
    const node = { handle, stat, path, parent, source, mount, ancestor }

    await verifyCurrent(node)

    return node
  } catch (error) {
    await handle.close()
    throw error
  }
}

export async function withWorkspaceScope<T>(
  root: string,
  parts: string[],
  operate: (node: Pinned, relative: string) => Promise<T>,
): Promise<T> {
  const selected = process.execArgv.includes('--permission') ? root : undefined

  if (
    process.platform !== 'linux' ||
    (await fs.statfs(selected ? '/proc/self/fdinfo/4' : procFds)).type !== 0x9fa0 ||
    !localFilesystems.has((await fs.statfs(selected ? `${procFds}/4/.` : '/')).type)
  )
    return refuse()
  const rootParts = selected ? [] : scopeParts(root, true)
  const handles: Pinned[] = []

  try {
    let node = (await pin(null, '', false, selected, rootParts.length > 0)) ?? refuse()

    handles.push(node)
    for (const name of [...rootParts, ...parts]) {
      if (!node.stat.isDirectory()) return refuse()
      node =
        (await pin(node, name, false, undefined, handles.length < rootParts.length)) ?? refuse()
      handles.push(node)
      if (handles.length <= rootParts.length + 1 && !node.stat.isDirectory()) return refuse()
    }
    await verifyChain(node)
    const output = await operate(node, parts.join('/'))

    await verifyChain(node)

    return output
  } finally {
    for (const node of handles.toReversed()) await node.handle.close()
  }
}

export async function withEntry(
  parent: Pinned,
  name: string,
  operate: (node: Pinned) => Promise<void>,
) {
  const node = await pin(parent, name, true)

  if (!node) return
  try {
    await operate(node)
    await verifyCurrent(node)
  } finally {
    await node.handle.close()
  }
}

export async function readFrom(node: Pinned, limit: number) {
  if (!node.stat.isFile() || node.stat.size > BigInt(limit)) return refuse()
  await verifyChain(node)
  const file = await fs.open(descriptor(node.handle), constants.O_RDONLY | constants.O_NONBLOCK)

  try {
    if (!same(node.stat, await file.stat({ bigint: true }))) return refuse()
    const bytes = Buffer.alloc(Number(node.stat.size) + 1)
    let length = 0

    while (length < bytes.length) {
      const { bytesRead } = await file.read(bytes, length, bytes.length - length, length)

      if (!bytesRead) break
      length += bytesRead
    }
    if (BigInt(length) !== node.stat.size || !same(node.stat, await file.stat({ bigint: true })))
      return refuse()
    await verifyChain(node)

    return bytes.subarray(0, length)
  } finally {
    await file.close()
  }
}

export async function listFrom(node: Pinned, limit: number) {
  if (!node.stat.isDirectory()) return refuse()
  await verifyChain(node)
  const directory = await fs.opendir(descriptor(node.handle))

  try {
    const names: string[] = []
    let visited = 0

    while (visited <= limit) {
      const entry = await directory.read()

      if (!entry) break
      visited += 1
      if (visited > limit) break
      if (safeName(entry.name)) names.push(entry.name)
    }
    await verifyChain(node)

    return { names: names.toSorted((a, b) => a.localeCompare(b, 'en-US')), visited }
  } finally {
    await directory.close()
  }
}

export type { Pinned }
