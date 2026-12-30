import { useEffect, useState } from 'react'

import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { NewAutomationDialog } from '../calendar/NewAutomationDialog'

import type { AgentTrigger } from '../../api/agent-trigger-types'

export function CopyAutomationButton({
  teamId,
  trigger,
  disabled,
  onSaved,
}: {
  teamId: string
  trigger: AgentTrigger
  disabled: boolean
  onSaved: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const sessions = useAgentSessions(teamId, undefined, undefined, undefined, !open)
  const conversations = (sessions.data ?? []).filter(
    (row) =>
      row.isOwner && row.teamId === teamId && !row.kind && !row.archivedAt && !row.parentSessionId,
  )

  useEffect(() => {
    if (open && sessions.error) toast.apiError(t('Could not load conversations'), sessions.error)
  }, [open, sessions.error])

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="xs"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        {t('Duplicate')}
      </Button>
      {open && trigger.cronExpression && (
        <NewAutomationDialog
          teamId={teamId}
          expression={trigger.cronExpression}
          conversations={conversations}
          copy={{
            source: trigger,
            onSaved,
            destinationsLoading: sessions.isPending,
            ...(sessions.isError ? { retryDestinations: () => void sessions.refetch() } : {}),
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}
