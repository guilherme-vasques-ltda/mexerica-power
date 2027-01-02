// Moves a finished clone folder into its destination and checks the destination (MEP-1383).
import { lstat, readdir, rename, rmdir } from 'node:fs/promises'

import { isInside } from '../../project-workspaces/paths.ts'

async function existingDestination(dest: string) {
  return lstat(dest).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  })
}

export async function assertDestinationFree(dest: string) {
  const existing = await existingDestination(dest)

  if (!existing) return
  if (!existing.isDirectory() || (await readdir(dest)).length > 0)
    throw new Error('Repository folder is not empty')
}

export async function placeClone(realRoot: string, dest: string, temp: string) {
  if (dest === realRoot || !isInside(realRoot, dest)) throw new Error('Invalid repository')
  const existing = await existingDestination(dest)

  if (existing) {
    if (!existing.isDirectory() || (await readdir(dest)).length > 0)
      throw new Error('Repository folder is not empty')
    await rmdir(dest)
  }
  await rename(temp, dest)
}
