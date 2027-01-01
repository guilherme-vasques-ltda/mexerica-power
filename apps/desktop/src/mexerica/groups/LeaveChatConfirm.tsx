// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { leaveSession } from '../../components/agent/channelPeople'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { NOW, queryClient } from '../../lib/query/client'
import { participantsQuery } from '../../lib/query/team'

import { leavingGroup } from './leavingGroup'

export function LeaveChatConfirm({
  teamId,
  chat,
  viewerId,
  close,
}: {
  teamId: string
  chat: string
  viewerId: string
  close: () => void
}) {
  const [pending, setPending] = useState(false)
  const query = useQuery({ ...participantsQuery(teamId, chat), ...NOW, retry: false }, queryClient)
  const people = query.data?.participants
  const busy = pending || query.isFetching

  async function confirm() {
    if (busy) return
    setPending(true)
    try {
      const latest = await query.refetch()

      if (!people || query.isError || latest.isError || !latest.data) return
      // The recency of the list matters even with an unchanged count or two identical names.
      if (JSON.stringify(people) !== JSON.stringify(latest.data.participants)) return
      await leaveSession(chat, teamId, viewerId)
      close()
    } catch (err) {
      toast.apiError(t('Could not leave the channel'), err, {
        fallback: t('Check your connection and try again.'),
      })
    } finally {
      setPending(false)
    }
  }

  return (
    <Modal
      open
      title={t('Leave chat')}
      appearance="prompt"
      width={420}
      onClose={pending ? undefined : close}
    >
      <div className="flex flex-col gap-4 px-5 pb-5">
        <p role="status" className="text-[13px] text-secondary">
          {query.isError
            ? t('Failed to load participants')
            : people
              ? leavingGroup(people, viewerId)
              : t('Loading members…')}
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" disabled={pending} onClick={close}>
            {t('Cancel')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={busy || !viewerId}
            onClick={() => void confirm()}
          >
            {query.isError ? t('Retry') : t('Leave chat')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
