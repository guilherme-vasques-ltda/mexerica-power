// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button } from '../../components/ui/button.tsx'
import { t } from '../../i18n/index.ts'
import { size } from '../files/labels.ts'

import { statusSummary } from './plain-status.ts'

import type { WorktreeStatus } from './contract.ts'
import type { CopyRow, CopyStatus } from './isolated-copies.ts'

export type RowState = {
  status?: CopyStatus
  raw?: WorktreeStatus[]
  bytes?: number | null
  busy?: boolean
  working?: boolean
}

export function CopyItem({
  row,
  state,
  onOpenFolder,
  onOpenConversation,
  onDiscard,
  onDeleteBranch,
}: {
  row: CopyRow
  state: RowState
  onOpenFolder: () => void
  onOpenConversation?: (sessionId: string) => void
  onDiscard: () => void
  onDeleteBranch: () => void
}) {
  const { status, bytes, busy, working } = state
  const sessionId = row.lead.sessionId
  const lines: string[] = []

  if (row.finished) lines.push(t('Finished. Its branch is still there.'))
  else if (!status) lines.push(t('Checking…'))
  else if (status.missing) lines.push(t('The isolated copy folder is missing. You can discard it.'))
  else {
    if (status.operation || status.locked) lines.push(t('Another Git action is running'))
    lines.push(
      ...statusSummary({
        id: row.lead.id,
        branch: null,
        head: null,
        dirty: false,
        staged: status.changed,
        modified: 0,
        untracked: 0,
        ignored: 0,
        ahead: status.ahead,
        behind: status.behind,
        conflicts: [],
        operation: null,
        locked: false,
        missing: false,
      }),
    )
  }
  let sizeText: string | null = null

  if (!row.finished)
    sizeText =
      bytes === undefined
        ? t('Calculating size…')
        : bytes === null
          ? t('Size unavailable')
          : size(bytes)

  return (
    <li className="flex flex-wrap items-start justify-between gap-3 border-b border-line-control/60 p-3 last:border-b-0">
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[14px] font-medium text-main">{row.title}</span>
          {busy && (
            <span className="rounded-md bg-surface-muted px-1.5 text-[11px] text-secondary">
              {t('In use')}
            </span>
          )}
        </div>
        <code className="block text-[12px] text-secondary">{row.lead.branch}</code>
        <p className="break-all text-[12px] text-tertiary">{row.location}</p>
        <p className="text-[12px] text-secondary">{lines.join(' · ')}</p>
        {busy && (
          <p role="status" className="text-[12px] text-tertiary">
            {t('The Bot is working here. Wait for it to finish.')}
          </p>
        )}
      </div>
      <div className="flex flex-col items-end gap-2">
        {sizeText && <span className="text-[13px] tabular-nums text-secondary">{sizeText}</span>}
        <div className="flex flex-wrap justify-end gap-2">
          {!row.finished && !row.setId && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={Boolean(busy || working) || status?.missing === true}
              onClick={onOpenFolder}
            >
              {t('Open folder')}
            </Button>
          )}
          {sessionId && onOpenConversation && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => onOpenConversation(sessionId)}
            >
              {t('Open conversation')}
            </Button>
          )}
          {row.finished ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={Boolean(busy || working)}
              onClick={onDeleteBranch}
            >
              {t('Delete finished branch')}
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={Boolean(busy || working) || !status || status.operation || status.locked}
              title={busy ? t('The Bot is working here. Wait for it to finish.') : undefined}
              onClick={onDiscard}
            >
              {t('Delete folder')}
            </Button>
          )}
        </div>
      </div>
    </li>
  )
}
