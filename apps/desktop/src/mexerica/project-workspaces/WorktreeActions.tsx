// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { FileDiff } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../components/Modal.tsx'
import { Button } from '../../components/ui/button.tsx'
import { Switch } from '../../components/ui/Switch.tsx'
import { t } from '../../i18n/index.ts'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout.tsx'
import { useTurnChangesEnabled } from '../turn-changes/preference.ts'
import { setPublishEnabled, usePublishEnabled } from './publish/publishPref.ts'

import type { WorktreeAction, WorktreeRecord, WorktreeStatus } from './contract.ts'

export function WorktreeActions({
  record,
  status,
  onClose,
  onAction,
  onRefresh,
  onTerminal,
  onChanges,
  onNew,
}: {
  record: WorktreeRecord
  status?: WorktreeStatus
  onClose: () => void
  onAction: (action: WorktreeAction) => Promise<boolean>
  onRefresh: () => Promise<unknown>
  onTerminal: () => Promise<unknown>
  onChanges?: () => Promise<unknown>
  onNew: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const turnChangesEnabled = useTurnChangesEnabled()
  const publishEnabled = usePublishEnabled()
  const publishLabel = t('Show a button to save, send and open a review when there are changes.')
  const ready = record.state === 'ready' && status && !status.missing
  const missing = record.state !== 'closed' && status?.missing === true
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
    <Modal
      open
      onClose={() => {
        if (!busy) onClose()
      }}
      title={t('Manage worktree')}
      description={<span className="break-all">{record.worktreeRoot}</span>}
      width={540}
      footer={
        <ModalFooter>
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onClose}>
            {t('Close')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody className="flex flex-col gap-4">
        <div className="grid gap-2 text-[13px] text-secondary">
          <div className="flex flex-wrap gap-2">
            <code className="text-primary">{record.branch}</code>
            <span aria-hidden>→</span>
            <code className="text-primary">{record.baseBranch}</code>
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
            <p role="alert" className="text-status-danger">
              {t('Worktree action failed. Check the branch, local changes and active processes.')}
            </p>
          )}
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-line-control pt-4">
          <div className="flex flex-col gap-0.5">
            <span className="text-[13px] text-main">{t('Save and send button')}</span>
            <span className="text-[12px] text-tertiary">{publishLabel}</span>
          </div>
          <Switch label={publishLabel} checked={publishEnabled} onChange={setPublishEnabled} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy || !ready}
            onClick={() => void run(() => onAction('folder'))}
          >
            {t('Open folder')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy || !ready}
            onClick={() => void run(onTerminal)}
          >
            {t('Open terminal')}
          </Button>
          {turnChangesEnabled && onChanges && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busy || !ready}
              onClick={() => void run(onChanges)}
            >
              <FileDiff className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />
              {t('What the Bot changed')}
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => void run(onRefresh)}
          >
            {t('Refresh')}
          </Button>
          {status?.operation === 'rebase' ? (
            <>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busy || Boolean(status.conflicts.length)}
                onClick={() => void run(() => onAction('continue'))}
              >
                {t('Continue rebase')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => void run(() => onAction('abort'))}
              >
                {t('Abort rebase')}
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busy || !canMutate || status.dirty}
                onClick={() => void run(() => onAction('rebase'))}
              >
                {t('Rebase')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busy || !canMutate || status.dirty || status.behind !== 0}
                onClick={() => void run(() => onAction('merge'))}
              >
                {t('Merge into base branch')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busy || (!missing && (!canMutate || status.dirty || status.ahead !== 0))}
                onClick={() => void run(() => onAction('complete'))}
              >
                {t('Remove integrated worktree')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busy || (!canMutate && !missing)}
                onClick={() => void run(() => onAction('discard'))}
              >
                {t('Discard worktree')}
              </Button>
            </>
          )}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy || !record.sessionId || Boolean(status?.operation)}
            onClick={() => void run(() => onAction('close'))}
          >
            {t('Detach worktree')}
          </Button>
          <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={onNew}>
            {t('New conversation in worktree')}
          </Button>
          {record.state === 'closed' && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => void run(() => onAction('delete-branch'))}
            >
              {t('Delete integrated branch')}
            </Button>
          )}
        </div>
      </ModalBody>
    </Modal>
  )
}
