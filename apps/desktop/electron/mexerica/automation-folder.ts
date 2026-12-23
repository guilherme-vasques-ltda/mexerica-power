import { realpath, stat } from 'node:fs/promises'
import path from 'node:path'

import type { HomeOperation } from '../../src/mexerica/home/contract.ts'

/**
 * The same request with where its folder really is on this computer: a permission counts only for
 * the real path, so a shortcut or other capital letters would be accepted and never used.
 * Undefined when there is no such folder here.
 */
export async function withRealFolder(op: HomeOperation): Promise<HomeOperation | undefined> {
  if (
    op.kind !== 'allowAutomationAction' ||
    !op.onThisComputer ||
    op.action.kind === 'open_site' ||
    !path.isAbsolute(op.action.target)
  )
    return op

  try {
    const target = await realpath(op.action.target)

    return (await stat(target)).isDirectory()
      ? { ...op, action: { ...op.action, target } }
      : undefined
  } catch {
    return undefined
  }
}
