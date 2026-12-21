import { Button } from '../../components/ui/button.tsx'
import { t } from '../../i18n/index.ts'

import { useBotFixEnabled } from './bot-fix-preference.ts'
import { conflictPrompt } from './plain-status.ts'

import type { WorktreeAction, WorktreeRecord, WorktreeStatus } from './contract.ts'
import type { ReactNode } from 'react'

/** Update, add to the main project and the paused-update buttons for one isolated copy. */
export function CopySyncButtons({
  record,
  status,
  busy,
  run,
  onAction,
  onAskBot,
  children,
}: {
  record: WorktreeRecord
  status?: WorktreeStatus
  busy: boolean
  run: (action: () => Promise<unknown>) => Promise<void>
  onAction: (action: WorktreeAction) => Promise<boolean>
  onAskBot?: (prompt: string) => void
  children?: ReactNode
}) {
  const ready = record.state === 'ready' && status && !status.missing
  const canMutate = ready && !status.locked && !status.operation && status.branch === record.branch

  if (status?.operation === 'rebase')
    return (
      <PausedUpdateButtons
        record={record}
        status={status}
        busy={busy}
        run={run}
        onAction={onAction}
        onAskBot={onAskBot}
      />
    )

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={busy || !canMutate || status.dirty}
        onClick={() => void run(() => onAction('rebase'))}
      >
        {t('Update from main project')}
      </Button>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={busy || !canMutate || status.dirty || status.behind !== 0}
        onClick={() => void run(() => onAction('merge'))}
      >
        {t('Add to main project')}
      </Button>
      {children}
    </>
  )
}

function PausedUpdateButtons({
  record,
  status,
  busy,
  run,
  onAction,
  onAskBot,
}: {
  record: WorktreeRecord
  status: WorktreeStatus
  busy: boolean
  run: (action: () => Promise<unknown>) => Promise<void>
  onAction: (action: WorktreeAction) => Promise<boolean>
  onAskBot?: (prompt: string) => void
}) {
  const botFix = useBotFixEnabled()

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={busy || Boolean(status.conflicts.length)}
        onClick={() => void run(() => onAction('continue'))}
      >
        {t('Continue update')}
      </Button>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={busy}
        onClick={() => void run(() => onAction('abort'))}
      >
        {t('Cancel update')}
      </Button>
      {status.conflicts.length > 0 && onAskBot && botFix && (
        <Button
          type="button"
          variant="primary"
          size="sm"
          disabled={busy}
          onClick={() => onAskBot(conflictPrompt(record, status))}
        >
          {t('Ask the Bot to fix')}
        </Button>
      )}
    </>
  )
}
