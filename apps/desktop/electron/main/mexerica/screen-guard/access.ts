// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What the main process asks before it looks at the screen: the person's protected apps and the
// system's screen recording permission.
import { app } from 'electron'

import { authSession } from '../../../auth-session.ts'
import { bundleRoot } from '../../local-runtime/index.ts'
import { screenHost } from '../../local-runtime/mac-screen.ts'
import { askMacPermission, readDesktopMacPermissions } from '../../mac-permissions.ts'
import { accountKeyOf } from '../../window-session-core.ts'
import { preferences } from '../skyberga/preferences.ts'

import { PROTECTED_WINDOW_NAMES } from './protected.ts'

import type { UserProtectedApp } from './protected.ts'

export function userProtectedApps(): readonly UserProtectedApp[] {
  try {
    const { api, userId } = authSession.context()
    const key = accountKeyOf(api, userId)

    return key ? preferences(app.getPath('userData')).load(key).userApps : []
  } catch {
    return []
  }
}

export const protectedNames = () => [
  ...PROTECTED_WINDOW_NAMES,
  ...userProtectedApps().map((entry) => entry.name),
]

export async function screenBlocked(): Promise<boolean> {
  if (process.platform !== 'darwin') return false
  const permissions = await readDesktopMacPermissions(screenHost(bundleRoot()))

  return permissions?.screen === false
}

export async function askScreenPermission(): Promise<void> {
  if (process.platform === 'darwin') await askMacPermission('screen', screenHost(bundleRoot()))
}
