// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Dialog } from '@base-ui/react/dialog'
import { useState } from 'react'

import { t } from '../../i18n/index.ts'

import type { WorktreeAction, WorktreeRecord, WorktreeStatus } from './contract.ts'

export function WorktreeActions({
  record,
  status,
  onClose,
  onAction,
  onRefresh,
  onTerminal,
  onNew,
}: {
  record: WorktreeRecord
  status?: WorktreeStatus
  onClose: () => void
  onAction: (action: WorktreeAction) => Promise<boolean>
  onRefresh: () => Promise<unknown>
  onTerminal: () => Promise<unknown>
  onNew: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const ready = record.state === 'ready' && status && !status.missing
  const canMutate = ready && !status.locked && !status.operation && status.branch === record.branch

  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    setError(false)
    try {
      await action()
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-modal bg-black/40" />
        <Dialog.Popup className="surface-raised fixed left-1/2 top-1/2 z-modal w-[min(90vw,540px)] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-line-control bg-surface p-5 shadow-lg">
          <Dialog.Title className="text-base font-semibold">{t('Manage worktree')}</Dialog.Title>
          <Dialog.Description className="mt-1 break-all text-sm text-secondary">
            {record.worktreeRoot}
          </Dialog.Description>
          <div className="my-3 grid gap-2 text-sm">
            <div className="flex flex-wrap gap-2">
              <code>{record.branch}</code>
              <span aria-hidden>→</span>
              <code>{record.baseBranch}</code>
            </div>
            {status && (
              <span>
                {t(
                  '{staged} staged · {modified} modified · {untracked} untracked · {ignored} ignored',
                  {
                    staged: status.staged,
                    modified: status.modified,
                    untracked: status.untracked,
                    ignored: status.ignored,
                  },
                )}
              </span>
            )}
            {status?.ahead != null && status.behind != null && (
              <span>
                {t('{ahead} ahead, {behind} behind', {
                  ahead: status.ahead,
                  behind: status.behind,
                })}
              </span>
            )}
            {status?.operation === 'rebase' && (
              <div role="status">
                <p>{t('Resolve conflicts in the terminal, then continue or abort the rebase.')}</p>
                <ul className="max-h-28 overflow-auto">
                  {status.conflicts.map((file) => (
                    <li key={file}>
                      <code>{file}</code>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {!ready && (status || record.state !== 'ready') && (
              <p role="status">{t('Worktree unavailable')}</p>
            )}
            {error && (
              <p role="alert">
                {t('Worktree action failed. Check the branch, local changes and active processes.')}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2 text-sm [&>button]:rounded [&>button]:border [&>button]:border-line-control [&>button]:px-2 [&>button]:py-1 [&>button:disabled]:opacity-40">
            <button
              type="button"
              disabled={busy || !ready}
              onClick={() => void run(() => onAction('folder'))}
            >
              {t('Open folder')}
            </button>
            <button type="button" disabled={busy || !ready} onClick={() => void run(onTerminal)}>
              {t('Open terminal')}
            </button>
            <button type="button" disabled={busy} onClick={() => void run(onRefresh)}>
              {t('Refresh')}
            </button>
            {status?.operation === 'rebase' ? (
              <>
                <button
                  type="button"
                  disabled={busy || Boolean(status.conflicts.length)}
                  onClick={() => void run(() => onAction('continue'))}
                >
                  {t('Continue rebase')}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run(() => onAction('abort'))}
                >
                  {t('Abort rebase')}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={busy || !canMutate || status.dirty}
                  onClick={() => void run(() => onAction('rebase'))}
                >
                  {t('Rebase')}
                </button>
                <button
                  type="button"
                  disabled={busy || !canMutate || status.dirty || status.behind !== 0}
                  onClick={() => void run(() => onAction('merge'))}
                >
                  {t('Merge into base branch')}
                </button>
                <button
                  type="button"
                  disabled={
                    busy ||
                    !canMutate ||
                    status.dirty ||
                    status.ahead !== 0 ||
                    Boolean(status.ignored)
                  }
                  onClick={() => void run(() => onAction('complete'))}
                >
                  {t('Remove integrated worktree')}
                </button>
                <button
                  type="button"
                  disabled={busy || !canMutate}
                  onClick={() => void run(() => onAction('discard'))}
                >
                  {t('Discard worktree')}
                </button>
              </>
            )}
            <button
              type="button"
              disabled={busy || !record.sessionId || Boolean(status?.operation)}
              onClick={() => void run(() => onAction('close'))}
            >
              {t('Detach worktree')}
            </button>
            <button type="button" disabled={busy} onClick={onNew}>
              {t('New conversation in worktree')}
            </button>
            {record.state === 'closed' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(() => onAction('delete-branch'))}
              >
                {t('Delete integrated branch')}
              </button>
            )}
            <Dialog.Close disabled={busy}>{t('Close')}</Dialog.Close>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
