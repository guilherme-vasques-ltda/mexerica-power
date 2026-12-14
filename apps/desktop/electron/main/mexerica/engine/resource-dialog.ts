import { showAppDialog } from '../../../app-dialog.ts'
import { authSession } from '../../../auth-session.ts'
import { t } from '../../i18n.ts'

import { unavailable } from './bindings.ts'
import { systemApproval } from './mac-system-approval.ts'

import type { Identity } from './profile.ts'
import type { Workspace } from './workspace-tools.ts'
import type { BrowserWindow } from 'electron'

type Target = {
  root: string
  directory: string
  parent: BrowserWindow
  active: () => boolean
  current: () => Identity | null
}

export function approveResource({
  root,
  directory,
  parent,
  active,
  current,
}: Target): NonNullable<Workspace['approveResource']> {
  return async ({ name, hash, details, signal, script }) => {
    const account = authSession.context()
    const owner = account.userId

    if (!owner) throw unavailable()
    const stop = AbortSignal.any([signal, account.signal, AbortSignal.timeout(45000)])
    const valid = () =>
      !stop.aborted &&
      !parent.isDestroyed() &&
      authSession.context() === account &&
      current()?.owner === owner &&
      active()

    if (!valid()) throw unavailable()
    const title = script ? t('Skills') : t('MCP servers')
    const accepted = await showAppDialog(
      parent,
      {
        title,
        message: `${title} · ${name}`,
        detail: `${t('Folder')}: ${root}\n\n${details}\n\nSHA-256: ${hash}`,
        confirmLabel: t('Approve once'),
        cancelLabel: t('Decline'),
      },
      { signal: stop, valid },
    )

    if (!accepted || !valid()) throw unavailable()
    const verify = await systemApproval(
      directory,
      script
        ? { kind: 'file', path: name, executable: true, ownerTurn: true, ownDevice: true }
        : { kind: 'command', externalNetwork: true, ownerTurn: true, ownDevice: true },
      { owner, hash, root, action: `${title} · ${name}` },
      stop,
      false,
    )
    let consumed = false

    return () => {
      if (consumed || !valid()) throw unavailable()
      consumed = true
      verify?.()
    }
  }
}
