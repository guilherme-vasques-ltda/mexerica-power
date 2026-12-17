import path from 'node:path'

import { app, BrowserWindow } from 'electron'

import { showAppDialog } from '../../../app-dialog.ts'
import { authSession } from '../../../auth-session.ts'
import { t } from '../../i18n.ts'

import { pilotKey } from './mac-system-approval.ts'
import { nativePins, workspaceTestBuild } from './workspace-test-build.ts'

import type { MenuItemConstructorOptions } from 'electron'

export function pilotMenu(): MenuItemConstructorOptions[] {
  if (!nativePins || !workspaceTestBuild || app.name !== 'Mexerica Piloto') return []
  const run = async (remove: boolean) => {
    const parent = BrowserWindow.getFocusedWindow()
    const account = authSession.context()

    if (!parent || !account.userId || account.signal.aborted) return
    const title = remove ? t('Remove key') : t('Test')
    const guard = {
      signal: account.signal,
      valid: () => !parent.isDestroyed() && authSession.context() === account,
    }

    if (
      remove &&
      !(await showAppDialog(
        parent,
        {
          title,
          message: `${app.name} · ${t('Approval')}`,
          confirmLabel: t('Remove key'),
        },
        guard,
      ))
    )
      return
    const success = await pilotKey(
      path.join(process.resourcesPath, 'mexerica-workspace'),
      account.userId,
      remove,
      account.signal,
    ).then(
      () => true,
      () => false,
    )

    await showAppDialog(parent, { title, message: success ? t('Ready') : t('Unavailable') }, guard)
  }

  return [
    {
      label: `${app.name} · ${t('Approval')}`,
      submenu: [
        { label: t('Test'), click: () => void run(false) },
        { label: t('Remove key'), click: () => void run(true) },
      ],
    },
  ]
}
