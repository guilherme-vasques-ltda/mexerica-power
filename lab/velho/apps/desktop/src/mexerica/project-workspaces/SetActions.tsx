import { useState } from 'react'

import { removalFolderName } from '../../../shared/mexerica/workspace-set-removal.ts'
import { Modal } from '../../components/Modal.tsx'
import { Button } from '../../components/ui/button.tsx'
import { t } from '../../i18n/index.ts'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout.tsx'

import { CopySyncButtons } from './CopySyncButtons.tsx'
import { disabledReason, plainActionError, statusSummary } from './plain-status.ts'
import { PublishButton } from './publish/PublishButton.tsx'

import type { WorkspaceSetStatus, WorktreeAction, WorktreeRecord } from './contract.ts'

type SetAction = 'complete' | 'discard'

/** Each folder gets its own update and add actions; finish and discard apply to every folder. */
export function SetActions({
  members,
  status,
  teamId,
  onClose,
  onAction,
  onMemberAction,
  onRefresh,
  onAskBot,
}: {
  members: WorktreeRecord[]
  status?: WorkspaceSetStatus
  teamId?: string
  onClose: () => void
  onAction: (action: SetAction) => Promise<void>
  onMemberAction?: (id: string, action: WorktreeAction) => Promise<boolean>
  onRefresh: () => Promise<unknown>
  onAskBot?: (prompt: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const rows = members.map((record) => {
    const current =
      record.state === 'closed'
        ? undefined
        : status?.members.find((member) => member.id === record.id)?.status

    return { record, current, reason: current && disabledReason(record, current) }
  })
  const open = rows.some(({ record }) => record.state !== 'closed')
  const blocked = rows.some(
    ({ record, current, reason }) => record.state !== 'closed' && (!current || Boolean(reason)),
  )

  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (caught) {
      setError(plainActionError(caught))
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
      title={t('Manage isolated copy')}
      description={t('Finishing or discarding applies to every folder in this copy.')}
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
        <ul className="grid gap-3 text-[13px] text-secondary">
          {rows.map(({ record, current, reason }) => (
            <li key={record.id} className="grid gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-main">{removalFolderName(record)}</span>
                <code className="text-primary">{record.branch}</code>
              </div>
              {current && statusSummary(current).map((line) => <span key={line}>{line}</span>)}
              {record.state === 'closed' ? (
                <span>{t('Folder removed')}</span>
              ) : (
                (record.state !== 'ready' || current?.missing) && (
                  <span>{t('Isolated copy unavailable')}</span>
                )
              )}
              {reason && <span role="status">{reason}</span>}
              {onMemberAction && record.state !== 'closed' && (
                <div
                  role="group"
                  aria-label={removalFolderName(record)}
                  className="flex flex-wrap gap-2 pt-1"
                >
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={busy || record.state !== 'ready' || !current || current.missing}
                    onClick={() => void run(() => onMemberAction(record.id, 'folder'))}
                  >
                    {t('Open folder')}
                  </Button>
                  <CopySyncButtons
                    record={record}
                    status={current}
                    busy={busy}
                    run={run}
                    onAction={(action) => onMemberAction(record.id, action)}
                    onAskBot={
                      onAskBot &&
                      ((prompt) => {
                        onAskBot(prompt)
                        onClose()
                      })
                    }
                  />
                  {teamId && (
                    <PublishButton
                      record={record}
                      status={current}
                      teamId={teamId}
                      onDone={onRefresh}
                    />
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
        {error && (
          <p role="alert" className="text-[13px] text-status-danger">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => void run(onRefresh)}
          >
            {t('Refresh')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy || !open || blocked}
            onClick={() => void run(() => onAction('complete'))}
          >
            {t('Finish isolated copy')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy || !open}
            onClick={() => void run(() => onAction('discard'))}
          >
            {t('Discard isolated copy')}
          </Button>
        </div>
      </ModalBody>
    </Modal>
  )
}
