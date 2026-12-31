import { useMutation, useQuery } from '@tanstack/react-query'
import { Pause, RefreshCw } from 'lucide-react'

import { api } from '../../api'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'

import type { GroupBotPauseReceipt } from '../../../shared/mexerica/group-bot-pause'
import type { ChannelAgent } from '../../api'

export function GroupLeadPause({ agents }: { agents: ChannelAgent[] }) {
  const leader = agents.find((agent) => agent.groupLead && agent.groupPause?.paused)

  if (!leader) return null

  return (
    <div role="status" className="flex items-center gap-2 px-4 py-1.5 text-xs text-secondary">
      <Pause aria-hidden="true" size={14} className="text-link" />
      {t('{name}, the channel lead, is paused here.', { name: leader.title })}
    </div>
  )
}

export function GroupBotPauseControls({
  teamId,
  channelId,
  agent,
  manage,
  refresh,
  openReview,
}: {
  teamId: string
  channelId: string
  agent: ChannelAgent
  manage: boolean
  refresh: () => void
  openReview: (agent: ChannelAgent) => void
}) {
  const pause = agent.groupPause
  const change = useMutation({
    mutationFn: () => api.agentChangeGroupBotPause(channelId, teamId, agent.sessionId),
    onSuccess: refresh,
    onError: (err) => {
      toast.apiError(t('Could not change the pause'), err, {
        fallback: t('Check your connection and try again.'),
      })
    },
  })

  if (!pause || (!pause.paused && (!manage || !pause.canPause || agent.inactiveGuest))) return null

  return (
    <div className="flex flex-wrap items-center gap-2 pb-1 ps-7 pe-1">
      {pause.paused && (
        <span className="flex items-center gap-1 text-xs text-secondary">
          <Pause aria-hidden="true" size={12} className="text-link" />
          {t('Paused in this channel')}
        </span>
      )}
      {manage && (
        <Button
          size="xs"
          variant="ghost"
          disabled={change.isPending}
          onClick={() => (pause.paused ? openReview(agent) : change.mutate())}
        >
          {pause.paused ? t('Review messages') : t('Pause in this channel')}
        </Button>
      )}
    </div>
  )
}

export function GroupBotPauseReview({
  teamId,
  channelId,
  agent,
  onClose,
  refresh,
}: {
  teamId: string
  channelId: string
  agent: ChannelAgent
  onClose: () => void
  refresh: () => void
}) {
  const review = useQuery({
    queryKey: queryKeys.groupBotPauseReview(teamId, channelId, agent.sessionId),
    queryFn: () => api.agentReviewGroupBotPause(channelId, teamId, agent.sessionId),
    gcTime: 0,
    refetchOnMount: 'always',
  })
  const change = useMutation({
    mutationFn: (receipt: GroupBotPauseReceipt) =>
      api.agentChangeGroupBotPause(channelId, teamId, agent.sessionId, receipt),
    onSuccess: () => {
      refresh()
      onClose()
    },
    onError: (err) => {
      toast.apiError(t('Could not change the pause'), err, {
        fallback: t('Check your connection and try again.'),
      })
      void review.refetch()
    },
  })
  const busy = change.isPending
  const shown = !review.isFetching && !review.isError ? review.data : undefined

  return (
    <Modal
      open
      onClose={busy ? undefined : onClose}
      title={t('Review messages')}
      description={agent.title}
      footer={
        <div className="flex justify-end gap-2 px-5 py-3">
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button
            disabled={!shown || busy}
            onClick={() => {
              if (shown) change.mutate(shown.receipt)
            }}
          >
            {t('Resume in this channel')}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 p-4 text-[13px] text-secondary">
        <p>{t('Resuming only allows new requests. Work already started can finish.')}</p>
        {review.isFetching && <p role="status">{t('Loading…')}</p>}
        {review.isError && !review.isFetching && (
          <div className="flex items-center gap-2">
            <p role="status">{t('Could not load messages.')}</p>
            <Button variant="ghost" onClick={() => void review.refetch()}>
              <RefreshCw size={14} />
              {t('Try again')}
            </Button>
          </div>
        )}
        {shown?.messages.length === 0 && <p>{t('No messages to review.')}</p>}
        {shown?.messages.length ? (
          <ul className="space-y-2">
            {shown.messages.map((message) => (
              <li key={message.id} className="rounded-md bg-surface-muted p-2">
                <div className="flex flex-wrap items-baseline justify-between gap-1">
                  <span className="font-medium text-main" dir="auto">
                    {message.author}
                  </span>
                  <time className="text-xs text-tertiary" dateTime={message.sentAt}>
                    {new Date(message.sentAt).toLocaleString()}
                  </time>
                </div>
                <p className="whitespace-pre-wrap break-words" dir="auto">
                  {message.text || t('Attachment')}
                </p>
              </li>
            ))}
          </ul>
        ) : null}
        {shown?.more && <p>{t('Earlier messages are in the conversation.')}</p>}
      </div>
    </Modal>
  )
}
