// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { Button } from '../../../components/ui/button.tsx'
import { t } from '../../../i18n/index.ts'

import { PublishDialog } from './PublishDialog.tsx'
import { usePublishEnabled } from './publishPref.ts'

import type { WorktreeRecord, WorktreeStatus } from '../contract.ts'

export function PublishButton({
  record,
  status,
  teamId,
  suggestedMessage,
  onDone,
}: {
  record: WorktreeRecord
  status?: WorktreeStatus
  teamId: string
  suggestedMessage?: string
  onDone?: () => unknown
}) {
  const enabled = usePublishEnabled()
  const [open, setOpen] = useState(false)
  const visible =
    enabled &&
    record.state === 'ready' &&
    status &&
    !status.missing &&
    !status.locked &&
    !status.operation &&
    (status.dirty || (status.ahead ?? 0) > 0)

  if (!visible) return null

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="titlebar-no-drag"
        onClick={() => setOpen(true)}
      >
        {record.pullUrl ? t('Send changes') : t('Send for review')}
      </Button>
      {open && (
        <PublishDialog
          key={`${teamId}/${record.id}`}
          record={record}
          teamId={teamId}
          suggestedMessage={suggestedMessage}
          onClose={() => setOpen(false)}
          onDone={onDone}
        />
      )}
    </>
  )
}
