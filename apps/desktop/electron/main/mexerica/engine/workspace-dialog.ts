import { isDeepStrictEqual } from 'node:util'

import { showAppDialog } from '../../../app-dialog.ts'
import { authSession } from '../../../auth-session.ts'
import { t } from '../../i18n.ts'

import { isWorkspaceEditPathAllowed } from './workspace-edit-policy.ts'

import type { EditHost } from './workspace-edits.ts'
import type { BrowserWindow } from 'electron'

type EditSummary = {
  path: string
  added: number
  removed: number
  alerts: readonly string[]
  requestId: string
}

function describeAlert(alert: string): string {
  switch (alert) {
    case 'special-target':
      return t('Other programs may automatically load or run this file.')
    case 'mode-or-executable':
      return t('The file is executable or its permissions changed.')
    case 'mass-removal':
      return t('This change removes a folder or many files.')
    case 'not-owner-turn':
      return t('The owner did not start this turn.')
    default:
      return alert
  }
}

export function workspaceDialogs(
  parent: BrowserWindow,
  owner: string,
  active: () => boolean,
): { approve: EditHost['approve']; summarize: (summary: EditSummary) => Promise<boolean> } {
  const account = authSession.context()
  const valid = () =>
    (process.platform === 'linux' || process.platform === 'darwin') &&
    Boolean(owner) &&
    account.userId === owner &&
    !account.signal.aborted &&
    authSession.context() === account &&
    !parent.isDestroyed() &&
    active()

  async function decide(options: () => Parameters<typeof showAppDialog>[1], bound = valid) {
    try {
      if (!bound()) return false

      return (
        (await showAppDialog(parent, options(), { signal: account.signal, valid: bound })) &&
        bound()
      )
    } catch {
      return false
    }
  }

  return {
    async approve(card) {
      const { scope, path, diff, hash } = card

      if (
        scope.owner !== owner ||
        scope.deviceOwner !== owner ||
        !/^[a-f0-9]{64}$/u.test(hash) ||
        !isWorkspaceEditPathAllowed(path) ||
        !diff
      )
        return null

      const snapshot = structuredClone(card)
      const ok = await decide(
        () => ({
          title: t('Review changes'),
          message: `${t('File')}: ${path}`,
          detail: diff,
          confirmLabel: t('Approve'),
          cancelLabel: t('Decline'),
        }),
        () => valid() && isDeepStrictEqual(card, snapshot),
      )

      return ok ? { hash, user: owner } : null
    },
    async summarize({ path, added, removed, alerts, requestId }) {
      if (
        !isWorkspaceEditPathAllowed(path) ||
        !/^[\w-]{1,128}$/u.test(requestId) ||
        ![added, removed].every((count) => Number.isSafeInteger(count) && count >= 0)
      )
        return false

      return decide(() => ({
        title: t('Summary'),
        message: `${t('File')}: ${path}`,
        detail: [
          `${t('Lines')}: +${String(added)} / −${String(removed)}`,
          ...(alerts.length ? [`${t('Warnings')}:\n${alerts.map(describeAlert).join('\n')}`] : []),
          `${t('Request')} · ${t('ID')}: ${requestId}`,
        ].join('\n\n'),
        confirmLabel: t('Undo'),
        cancelLabel: t('Close'),
      }))
    },
  }
}
