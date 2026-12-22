import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { TriggerEditModal } from './TriggerEditModal'

import type { AgentTrigger } from '../../api/agent-trigger-types'

export function EditTriggerButton({
  teamId,
  trigger,
  disabled,
  onOpenConversation,
}: {
  teamId: string
  trigger: AgentTrigger
  disabled?: boolean
  onOpenConversation?: (sessionId: string) => void
}) {
  const [open, setOpen] = useState(false)

  if (trigger.canManage !== true) return null

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="xs"
        disabled={disabled}
        className="self-start"
        onClick={() => setOpen(true)}
      >
        {t('Edit')}
      </Button>
      {open && (
        <TriggerEditModal
          teamId={teamId}
          triggerId={trigger.id}
          onOpenConversation={onOpenConversation}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}
