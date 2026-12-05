import { homedir } from 'node:os'
import { isAbsolute, join, resolve, sep } from 'node:path'

/** Folders that belong to someone else: Nuphos's, and the session homes a cleanup reclaims. */
const FOREIGN = new Set(['.nuphos', 'session-homes'])

/**
 * The disk provider's root: the operator's folder, or ~/.mexerica/storage. A relative folder, or
 * one inside Nuphos's folder or a session home, is refused so nothing of ours lands there.
 */
export function botStorageRoot(dir: string, home = homedir()): string {
  const root = dir || join(home, '.mexerica', 'storage')

  if (!isAbsolute(root)) throw new Error('MEXERICA_BOT_STORAGE_DIR must be an absolute path')
  const resolved = resolve(root)

  if (resolved.split(sep).some((part) => FOREIGN.has(part)))
    throw new Error('MEXERICA_BOT_STORAGE_DIR must not be inside another app or a session home')

  return resolved
}
