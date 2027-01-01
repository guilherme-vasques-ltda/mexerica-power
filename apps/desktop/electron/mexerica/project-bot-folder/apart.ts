import { readlink, realpath } from 'node:fs/promises'
import path from 'node:path'

import { isInside } from '../../project-workspaces/paths.ts'

import type { LinkedRepo } from '../project-repos/linked.ts'

/** Where a folder really is, or would be when it is not there; any other doubt is an error. */
async function real(folder: string): Promise<string> {
  return realpath(folder).catch(async (error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT' || !path.isAbsolute(folder)) throw error
    const target = await readlink(folder).catch((cause: NodeJS.ErrnoException) => {
      if (cause.code === 'ENOENT') return undefined
      throw cause
    })
    const above = path.dirname(folder)

    // The drive itself is not there.
    if (above === folder) return folder

    // A link to what is not there, or a name not taken yet in a folder that may itself be reached by one.
    return target === undefined
      ? path.join(await real(above), path.basename(folder))
      : real(path.isAbsolute(target) ? target : `${await real(above)}${path.sep}${target}`)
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
