// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { ModalBody } from '../dialog/ModalLayout'

import { TriggerItemsList } from './TriggerItemsList'

import type { AgentTrigger } from '../../api/agent-trigger-types'

type Props = {
  trigger: AgentTrigger
  teamId: string
  onOpenConversation: (sessionId: string) => void
}

export function TriggerResultsButton(props: Props) {
  const userId = useCurrentUser()?.id
  const { trigger, teamId } = props

  if (trigger.itemJobs !== true || trigger.userId !== userId || trigger.teamId !== teamId)
    return null

  return <ResultsButton key={JSON.stringify([teamId, userId, trigger.id])} {...props} />
}

function ResultsButton({ trigger, teamId, onOpenConversation }: Props) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button type="button" size="xs" variant="secondary" onClick={() => setOpen(true)}>
        {t('View results')}
      </Button>
      {open && (
        <Modal
          open
          title={t('Private results')}
          description={trigger.name}
          onClose={() => setOpen(false)}
          width={560}
        >
          <ModalBody>
            <TriggerItemsList
              teamId={teamId}
              triggerId={trigger.id}
              filterable
              onOpenConversation={(sessionId) => {
                setOpen(false)
                onOpenConversation(sessionId)
              }}
            />
          </ModalBody>
        </Modal>
      )}
    </>
  )
}
