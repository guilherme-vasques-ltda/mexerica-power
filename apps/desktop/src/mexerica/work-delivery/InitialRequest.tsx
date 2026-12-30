import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { api } from '../../api'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { NOW, queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { ModalBody } from '../dialog/ModalLayout'
import { readHistoryPage } from '../search/historyPage'

import { initialRequest, isOwnedWork } from './initial-request'

export function InitialRequest({
  teamId,
  sessionId,
  userId,
}: {
  teamId: string
  sessionId: string
  userId: string
}) {
  const [open, setOpen] = useState(false)
  const title = t('Initial request')
  const request = useQuery(
    {
      queryKey: queryKeys.initialWorkRequest(teamId, userId, sessionId),
      enabled: open,
      ...NOW,
      gcTime: 0,
      queryFn: async () => {
        const row = await api.agentGetConversation(sessionId, teamId, {
          messages: 'omit',
          runtimeState: 'omit',
        })

        if (row.sessionId !== sessionId || !isOwnedWork(row, teamId, userId)) return null

        return initialRequest(
          await readHistoryPage(teamId, sessionId, { before: 1, limit: 1 }),
          userId,
        )
      },
    },
    queryClient,
  )

  return (
    <>
      <Button size="xs" variant="secondary" onClick={() => setOpen(true)}>
        {t('View initial request')}
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title={title} width={600}>
        <ModalBody className="py-4">
          {request.isError || request.data === null ? (
            <div role="status" className="flex flex-wrap items-center gap-2">
              <span>{t('Initial request unavailable')}</span>
              <Button size="xs" variant="secondary" onClick={() => void request.refetch()}>
                {t('Try again')}
              </Button>
            </div>
          ) : request.isFetching || request.data === undefined ? (
            <div role="status">{t('Loading…')}</div>
          ) : (
            <p className="whitespace-pre-wrap break-words select-text">{request.data}</p>
          )}
        </ModalBody>
      </Modal>
    </>
  )
}
