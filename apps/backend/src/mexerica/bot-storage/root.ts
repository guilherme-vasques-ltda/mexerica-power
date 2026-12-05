import { lstatSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path'

/** Folders that belong to someone else: Nuphos's, and the session homes a cleanup reclaims. */
const FOREIGN = new Set(['.nuphos', 'session-homes'])

const foreign = (path: string) => path.split(sep).some((part) => FOREIGN.has(part.toLowerCase()))

/** The real place of the path's nearest existing ancestor, with the rest appended as written. */
function physical(path: string): string {
  let existing = path
  let rest = ''

  for (;;) {
    try {
      return join(realpathSync(existing), rest)
    } catch {
      // A link whose target does not exist yet could later point anywhere: refuse it.
      if (lstatSync(existing, { throwIfNoEntry: false })?.isSymbolicLink())
        throw new Error('MEXERICA_BOT_STORAGE_DIR must not go through a broken link')
      const parent = dirname(existing)

      if (parent === existing) return path
      rest = join(basename(existing), rest)
      existing = parent
    }
  }
}

/**
 * The disk provider's root: the operator's folder, or ~/.mexerica/storage. A relative folder, or
 * one inside Nuphos's folder or a session home (by name, in any case, or through a link), is
 * refused so nothing of ours lands there.
 */
export function botStorageRoot(dir: string, home = homedir()): string {
  const root = dir || join(home, '.mexerica', 'storage')

  if (!isAbsolute(root)) throw new Error('MEXERICA_BOT_STORAGE_DIR must be an absolute path')
  const resolved = resolve(root)

  if (foreign(resolved) || foreign(physical(resolved)))
    throw new Error('MEXERICA_BOT_STORAGE_DIR must not be inside another app or a session home')

  return resolved
}
