// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { GitBranch } from 'lucide-react'

import { t } from '../../i18n/index.ts'

import { changedFileCount, fileCountLabel, statusSummary } from './plain-status.ts'

import type { WorktreeRecord, WorktreeStatus } from './contract.ts'

export function WorktreeBadge({
  record,
  status,
  onOpen,
  label,
}: {
  record: WorktreeRecord
  status?: WorktreeStatus
  onOpen: () => void
  label?: string
}) {
  const changes = status ? changedFileCount(status) : 0
  const summary = status ? statusSummary(status).join(' · ') : undefined

  return (
    <button
      type="button"
      className="titlebar-no-drag flex min-w-0 items-center gap-1 rounded px-2 py-1 text-xs text-secondary hover:bg-state-hover"
      onClick={onOpen}
      aria-label={
        label ? t('Manage isolated copy of {folder}', { folder: label }) : t('Manage isolated copy')
      }
      title={summary}
    >
      <GitBranch aria-hidden className="size-3.5 shrink-0" />
      <span className="truncate">{label ?? status?.branch ?? record.branch}</span>
      {label && status && (
        <span className="whitespace-nowrap text-tertiary">{statusSummary(status)[0]}</span>
      )}
      {!label && changes > 0 && (
        <span className="whitespace-nowrap">{fileCountLabel(changes)}</span>
      )}
      {Boolean(status?.conflicts.length) && <span>{t('Files to fix')}</span>}
      {(status?.missing || record.state !== 'ready') && (
        <span>{t('Isolated copy unavailable')}</span>
      )}
    </button>
  )
}
