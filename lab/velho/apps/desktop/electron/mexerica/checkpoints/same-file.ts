// A copy is made only of the file the scan saw (MEP-1305): once it is open and again once it is
// read, the file and every folder above it, up to the root, must still be the ones the scan saw,
// none of them a link.
import { lstat, realpath } from 'node:fs/promises'
import path from 'node:path'

import type { Guard } from './store.ts'
import type { Entry, Scan } from './types.ts'

export type Seen = { dev: number | bigint; ino: number | bigint }

export const sameNode = (a: Seen, b: Seen) =>
  Number(a.dev) === Number(b.dev) && Number(a.ino) === Number(b.ino)

/** The root as it was accepted: a folder, not a link, still under its own path. */
export async function rootNode(root: string): Promise<Seen> {
  const info = await lstat(root)

  if (!info.isDirectory() || (await realpath(root)) !== root) throw new Error('Folder moved')

  return { dev: info.dev, ino: info.ino }
}

/** The file open is the one the scan saw, and every folder above it, up to the root, too. */
export function sameAsScanned(
  root: string,
  rootSeen: Seen,
  entries: Scan['entries'],
  rel: string,
): Guard {
  const parts = rel.split('/')
  const chain = [{ abs: root, seen: rootSeen as Seen | undefined }]

  for (let depth = 1; depth < parts.length; depth += 1) {
    const seen = entries[parts.slice(0, depth).join('/')] as Entry | undefined

    chain.push({
      abs: path.join(root, ...parts.slice(0, depth)),
      seen: seen?.kind === 'dir' ? seen : undefined,
    })
  }
  const parent = chain[chain.length - 1].abs

  return async (opened) => {
    if (!sameNode(entries[rel], opened)) return false
    for (const { abs, seen } of chain) {
      const now = await lstat(abs).catch(() => null)

      if (!seen || !now?.isDirectory() || !sameNode(seen, now)) return false
    }

    return (await realpath(parent).catch(() => '')) === parent
  }
}
