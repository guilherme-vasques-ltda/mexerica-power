// Which folder a round may keep copies of (MEP-1305). The path comes from the server, so it is
// checked here again: a folder this account picked on this computer, still the same folder,
// never a system folder, the app's own data, or a folder that holds the app's data.
import { createHash } from 'node:crypto'
import { lstat, realpath } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { controls, folderIdentity, isInside } from '../../project-workspaces/paths.ts'
import { tooBroad } from '../project-folders-core.ts'

import type { Folder } from './types.ts'

const SYSTEM = [
  '/etc',
  '/bin',
  '/sbin',
  '/usr',
  '/System',
  '/Library',
  '/Applications',
  '/proc',
  '/sys',
  '/dev',
  '/private/etc',
  'C:\\Windows',
  'C:\\Program Files',
  'C:\\Program Files (x86)',
  'C:\\ProgramData',
]

export type RootsContext = {
  /** The app's own data, copies included. */
  userData: string
  /** Where this account's copies live. */
  ownerDir: string
  ownerRef: string
  home?: string
  /** Folders this account picked here, as they were when picked. */
  allowed: () => Promise<{ path: string; identity: string }[]>
}

export type Refusal = 'invalid' | 'broad' | 'system' | 'app_data' | 'unknown' | 'missing'

const same = (a: string, b: string) =>
  process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b

export async function acceptFolder(
  workingDir: string,
  ctx: RootsContext,
): Promise<Folder | Refusal> {
  if (
    typeof workingDir !== 'string' ||
    !path.isAbsolute(workingDir) ||
    workingDir.length > 4096 ||
    controls.test(workingDir) ||
    workingDir.split(/[\\/]/).includes('..')
  )
    return 'invalid'
  try {
    if (!(await lstat(workingDir)).isDirectory()) return 'invalid'
  } catch {
    return 'missing'
  }
  let canonical: string
  let identity: string

  try {
    ;({ path: canonical, identity } = await folderIdentity(workingDir))
  } catch {
    return 'missing'
  }
  if (tooBroad(canonical, ctx.home ?? os.homedir())) return 'broad'
  if (SYSTEM.some((dir) => same(canonical, dir) || isInside(dir, canonical))) return 'system'
  const userData = await realpath(ctx.userData).catch(() => path.resolve(ctx.userData))

  if (same(canonical, userData) || isInside(userData, canonical) || isInside(canonical, userData))
    return 'app_data'
  const allowed = await ctx.allowed().catch(() => [])

  if (!allowed.some((item) => same(item.path, canonical) && item.identity === identity))
    return 'unknown'
  const rootId = createHash('sha256')
    .update(`mexerica-checkpoints\0${ctx.ownerRef}\0${canonical}\0${identity}`)
    .digest('hex')
    .slice(0, 32)

  return { root: canonical, identity, vault: path.join(ctx.ownerDir, rootId) }
}
