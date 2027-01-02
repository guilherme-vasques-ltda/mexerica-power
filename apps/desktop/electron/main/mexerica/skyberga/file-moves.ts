// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Renames or moves one file or folder on the disk, with no window and no pointer. Only inside the
// person's Desktop, Documents and Downloads, and never over something that is already there.
import { link, lstat, mkdir, realpath, rename, unlink } from 'node:fs/promises'
import { basename, dirname, extname, join, relative, sep } from 'node:path'

import { isOrders } from './file-secrets.ts'

export const MOVE_FOLDERS = ['Desktop', 'Documents', 'Downloads'] as const
export type MoveFolder = (typeof MOVE_FOLDERS)[number]
export type MoveFileStep = { action: 'move_file'; from: string; to: string }
export type MoveFileResult = 'done' | 'not_found' | 'target_changed' | 'invalid_request' | 'failed'

const isMissing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT'

export const entry = (path: string) =>
  lstat(path).catch((error: unknown) => {
    if (isMissing(error)) return null
    throw error
  })

/** `Desktop/old name.txt`, or the same after `~/`: nothing hidden and no way out of the folder. */
export function isMovePath(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 500) return false
  const [root, ...names] = value.replace(/^~\//u, '').split('/')

  return (
    MOVE_FOLDERS.some((folder) => folder === root) &&
    names.length > 0 &&
    names.every((name) => name.trim() && !name.startsWith('.') && !/[\p{Cc}\\:]/u.test(name))
  )
}

export function readMoveFile(value: Record<string, unknown>): MoveFileStep | null {
  const { action, from, to, ...rest } = value

  return action === 'move_file' && !Object.keys(rest).length && isMovePath(from) && isMovePath(to)
    ? { action, from, to }
    : null
}

/** The nearest folder of `path` that exists has to be inside `root` once every link is followed. */
export async function isInside(root: string, path: string) {
  let folder = dirname(path)

  while (folder !== root && !(await entry(folder))) folder = dirname(folder)
  const way = relative(await realpath(root), await realpath(folder))

  return way !== '..' && !way.startsWith(`..${sep}`)
}

export type Folders = (name: MoveFolder) => string

/** Where a path of these folders is on the disk. */
export function placeIn(folder: Folders, path: string) {
  const [root, ...names] = path.replace(/^~\//u, '').split('/')
  const base = folder(root as MoveFolder)

  return { base, path: join(base, ...names) }
}

export function createFileMoves(folder: Folders) {
  const place = (path: string) => placeIn(folder, path)

  return async ({ from, to }: MoveFileStep): Promise<MoveFileResult> => {
    const source = place(from)
    const target = place(to)

    try {
      const moved = await entry(source.path)

      if (!moved) return 'not_found'
      if (!moved.isFile() && !moved.isDirectory()) return 'invalid_request'
      const there = await entry(target.path)

      if (there?.isDirectory() && there.ino !== moved.ino)
        target.path = join(target.path, basename(source.path))
      // "Rename it to budget" keeps the file a text file.
      else if (moved.isFile() && !extname(target.path)) target.path += extname(source.path)
      // Nor does it become, by another name, a file that gives orders to an Agent.
      if (target.path.startsWith(source.path + sep) || isOrders(target.path))
        return 'invalid_request'
      if (
        !(await isInside(source.base, source.path)) ||
        !(await isInside(target.base, target.path))
      )
        return 'invalid_request'
      const taken = await entry(target.path)

      // The same file under a name that only changes case is not in its own way.
      if (taken && (taken.ino !== moved.ino || target.path === source.path)) return 'target_changed'
      await mkdir(dirname(target.path), { recursive: true })
      if (moved.isFile() && !taken) {
        // Unlike a rename, a link fails when something took the name in the meantime.
        await link(source.path, target.path)
        await unlink(source.path)
      } else await rename(source.path, target.path)

      return (await entry(target.path))?.ino === moved.ino ? 'done' : 'failed'
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'EEXIST' ? 'target_changed' : 'failed'
    }
  }
}
