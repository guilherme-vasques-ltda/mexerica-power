import { realpath } from 'node:fs/promises'
import path from 'node:path'

import { isInside } from '../../project-workspaces/paths.ts'

import type { LinkedRepo } from '../project-repos/linked.ts'

/** Where a folder really is, or the path itself when it is not there; any other doubt is an error. */
async function real(folder: string) {
  return realpath(folder).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' && path.isAbsolute(folder)) return path.resolve(folder)
    throw error
  })
}

const touch = (a: string, b: string) => isInside(a, b) || isInside(b, a)

/** Whether a project's folder, with those linked in it, touches none a reserved Bot works in. */
export async function standsApart(root: string, apart: string[], links: LinkedRepo[]) {
  const placed = await Promise.all(
    links.map(async (link) => ({ root: await real(link.root), path: await real(link.path) })),
  )
  const withLinks = async (folder: string) => {
    const here = await real(folder)

    return [here, ...placed.flatMap((link) => (link.root === here ? [link.path] : []))]
  }
  const mine = await withLinks(root)
  const theirs = (await Promise.all(apart.map(withLinks))).flat()

  return !mine.some((folder) => theirs.some((other) => touch(folder, other)))
}
