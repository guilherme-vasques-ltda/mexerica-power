// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { lstat, realpath } from 'node:fs/promises'
import path from 'node:path'

import { digest } from '../project-memory/sources-git.ts'

export const hashPattern = /^[a-f0-9]{64}$/
export const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
export const oidPattern = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/
export const controls = /\p{Cc}/u

export function requireUuid(id: unknown): string {
  if (typeof id !== 'string' || !uuidPattern.test(id)) throw new Error('Invalid record ID')

  return id
}

export function managedWorktreePath(directory: string, repositoryId: string, id: string) {
  if (!hashPattern.test(repositoryId)) throw new Error('Invalid repository ID')

  return path.join(directory, 'worktrees', repositoryId, requireUuid(id))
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
