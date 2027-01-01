// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { lstat, realpath } from 'node:fs/promises'
import path from 'node:path'

import { digest } from '../project-memory/sources-git.ts'

export const hashPattern = /^[a-f0-9]{64}$/
export const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
export const oidPattern = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/
export const controls = /\p{Cc}/u
export const setNamePattern = /^[a-z0-9][a-z0-9._-]{0,63}$/i

export function requireUuid(id: unknown): string {
  if (typeof id !== 'string' || !uuidPattern.test(id)) throw new Error('Invalid record ID')

  return id
}

const fullWorktreePath = (directory: string, repositoryId: string, id: string) =>
  path.join(directory, 'worktrees', repositoryId, id)

/** Short on Windows: Git refuses a checkout whose own path passes some 220 characters there. */
export function managedWorktreePath(
  directory: string,
  repositoryId: string,
  id: string,
  platform = process.platform,
) {
  if (!hashPattern.test(repositoryId)) throw new Error('Invalid repository ID')
  requireUuid(id)

  return platform === 'win32'
    ? path.join(directory, 'w', repositoryId.slice(0, 8), id.slice(0, 8))
    : fullWorktreePath(directory, repositoryId, id)
}

export function setRootPath(directory: string, setId: string) {
  return path.join(directory, 'sets', requireUuid(setId))
}

export function setMemberPath(directory: string, setId: string, name: string) {
  if (typeof name !== 'string' || !setNamePattern.test(name) || name === '.' || name === '..')
    throw new Error('Invalid workspace set member name')

  return path.join(setRootPath(directory, setId), name)
}

function trimNameEdges(value: string) {
  let start = 0
  let end = value.length

  while (start < end && !/[a-z0-9]/.test(value.charAt(start))) start += 1
  while (end > start && !/[a-z0-9]/.test(value.charAt(end - 1))) end -= 1

  return value.slice(start, end)
}

export function setMemberName(source: string, used: Set<string>) {
  const sanitized = source.toLowerCase().replace(/[^a-z0-9._-]+/g, '-')
  const cleaned = trimNameEdges(sanitized.slice(0, 64))
  const base = cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : 'repo'
  let name = base
  let suffix = 2

  while (used.has(name)) {
    const tail = `-${String(suffix)}`
    const stem = trimNameEdges(base.slice(0, 64 - tail.length)) || 'repo'

    name = `${stem}${tail}`
    suffix += 1
  }
  used.add(name)

  return name
}

export function expectedRoot(
  directory: string,
  record: { id: string; repositoryId: string; setId?: string; worktreeRoot: string },
) {
  if (!record.setId) {
    const managed = managedWorktreePath(directory, record.repositoryId, record.id)
    const full = fullWorktreePath(directory, record.repositoryId, record.id)

    // A copy made before the short path stays where it is.
    return record.worktreeRoot === full ? full : managed
  }

  return setMemberPath(directory, record.setId, path.basename(record.worktreeRoot))
}

export function branchSlug(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-z0-9_][a-z0-9_-]{0,47}$/i.test(value))
    throw new Error('Invalid worktree branch name')

  return value.toLowerCase()
}

export function relativeFolder(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length > 1024 ||
    controls.test(value) ||
    value.includes(':') ||
    /^[\\/]/.test(value) ||
    value.split(/[\\/]/).includes('..')
  )
    throw new Error('Invalid relative directory')

  return (
    value
      .split(/[\\/]/)
      .filter((part) => part && part !== '.')
      .join('/') || '.'
  )
}

export function isInside(root: string, target: string): boolean {
  const relative = path.relative(root, target)

  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
}

export async function folderIdentity(folder: string) {
  if (!path.isAbsolute(folder) || controls.test(folder) || folder.length > 4096)
    throw new Error('Invalid project directory')
  const stat = await lstat(folder, { bigint: true })

  if (!stat.isDirectory()) throw new Error('Project directory is unavailable')
  const canonical = await realpath(folder)

  return {
    path: canonical,
    identity: digest([canonical, stat.dev, stat.ino, stat.birthtimeNs].join('\0')),
  }
}

export async function safeFolder(root: string, relative: string) {
  let target = root

  for (const part of relativeFolder(relative).split('/')) {
    target = path.join(target, part)
    if (!(await lstat(target)).isDirectory()) throw new Error('Unexpected directory entry')
  }
  const canonical = await realpath(target)

  if (canonical !== target || !isInside(root, canonical))
    throw new Error('Directory escaped project')

  return target
}
