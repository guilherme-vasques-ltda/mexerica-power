// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { GitBranch } from 'lucide-react'

import { t } from '../../i18n/index.ts'

import type { WorktreeRecord, WorktreeStatus } from './contract.ts'

export function WorktreeBadge({
  record,
  status,
  onOpen,
}: {
  record: WorktreeRecord
  status?: WorktreeStatus
  onOpen: () => void
}) {
  const changes = status
    ? status.staged + status.modified + status.untracked + status.conflicts.length
    : 0

  return (
    <button
      type="button"
      className="titlebar-no-drag flex min-w-0 items-center gap-1 rounded px-2 py-1 text-xs text-secondary hover:bg-state-hover"
      onClick={onOpen}
      aria-label={t('Manage worktree')}
    >
      <GitBranch aria-hidden className="size-3.5 shrink-0" />
      <span className="truncate">{status?.branch ?? record.branch}</span>
      {status?.ahead != null && status.behind != null && (
        <span
          className="whitespace-nowrap"
          title={t('{ahead} ahead, {behind} behind', {
            ahead: status.ahead,
            behind: status.behind,
          })}
        >
          {t('↑{ahead} ↓{behind}', { ahead: status.ahead, behind: status.behind })}
        </span>
      )}
      {changes > 0 && (
        <span className="whitespace-nowrap">{t('{count} changes', { count: changes })}</span>
      )}
      {Boolean(status?.conflicts.length) && <span>{t('Conflicts')}</span>}
      {(status?.missing || record.state !== 'ready') && <span>{t('Worktree unavailable')}</span>}
    </button>
  )
}
