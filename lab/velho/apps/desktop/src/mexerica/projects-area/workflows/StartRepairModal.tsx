import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { AppSelect } from '../../../components/ui/select'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { LoadFailed } from '../../../views/settings/shared'
import { ModalBody, ModalFooter } from '../../dialog/ModalLayout'

import { runDateLabel } from './labels'
import { stoppedAutomationsQuery } from './queries'

import type { StoppedAutomation } from './model'

function stoppedText(automation: StoppedAutomation): string {
  const parts: string[] = []

  if (automation.failures > 0)
    parts.push(t('Failed runs in a row: {count}', { count: automation.failures }))
  const at = automation.stoppedAt && runDateLabel(automation.stoppedAt)

  if (at) parts.push(t('Stopped on {date}', { date: at }))

  return parts.join(' · ')
}

/** Starting a repair: its owner picks which stopped automation it is for. */
export function StartRepairModal({
  teamId,
  userId,
  projectId,
  starting,
  onStart,
  onClose,
}: {
  teamId: string
  userId: string
  projectId: string
  starting: boolean
  onStart: (automationId: string) => void
  onClose: () => void
}) {
  const query = useQuery(stoppedAutomationsQuery(teamId, userId, projectId), queryClient)
  const automations = query.data ?? []
  const [chosenId, setChosenId] = useState('')
  const chosen = automations.find((row) => row.id === chosenId) ?? automations[0]
  const about = chosen && stoppedText(chosen)

  return (
    <Modal
      open
      onClose={starting ? undefined : onClose}
      title={t('Repair an automation')}
      description={t('The Bot looks for the cause first. Nothing changes until you approve.')}
      width={480}
      closeOnBackdrop={false}
      footer={
        <ModalFooter>
          <Button type="button" variant="ghost" size="sm" disabled={starting} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!chosen || starting}
            onClick={() => chosen && onStart(chosen.id)}
          >
            {starting ? t('Starting…') : t('Start run')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody className="flex flex-col gap-1 text-[12.5px]">
        {query.isLoading && (
          <p role="status" className="text-secondary">
            {t('Loading…')}
          </p>
        )}
        {query.isError && (
          <LoadFailed
            message={t('Could not load your automations.')}
            onRetry={() => void query.refetch()}
          />
        )}
        {query.isSuccess && !chosen && (
          <p role="status" className="text-secondary">
            {t('None of your automations in this project is stopped.')}
          </p>
        )}
        {chosen && (
          <>
            <span className="text-secondary">{t('Stopped automation')}</span>
            <AppSelect
              value={chosen.id}
              onValueChange={setChosenId}
              options={automations.map((row) => ({ value: row.id, label: row.name }))}
              ariaLabel={t('Stopped automation')}
              disabled={starting}
            />
            {about && <p className="text-[12px] text-tertiary">{about}</p>}
          </>
        )}
      </ModalBody>
    </Modal>
  )
}
