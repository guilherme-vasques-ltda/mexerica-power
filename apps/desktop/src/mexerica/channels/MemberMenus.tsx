import { useMutation } from '@tanstack/react-query'
import { AtSign, Info, LogOut, MessageCircle, Pause, Play, UserMinus } from 'lucide-react'

import { botChip } from '../../../shared/mexerica/channel-mentions'
import { api } from '../../api'
import { openChatWithBot } from '../../components/channels/botChannel'
import { MenuItem, MenuSeparator } from '../../components/ui/menu'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import type { ChannelAgent } from '../../api'

/** What can be done with an Agent of the channel. */
export function AgentMenu({
  agent,
  teamId,
  channelId,
  note,
  own,
  canManage,
  onMention,
  onOpenBot,
  onOpenSession,
  onChanged,
  onReview,
  onRemove,
}: {
  agent: ChannelAgent
  teamId: string
  channelId: string
  /** Why it cannot answer now, and what to do. */
  note?: string
  own: boolean
  canManage: boolean
  onMention?: (name: string, id: string) => void
  onOpenBot: (bot: string) => void
  onOpenSession: (sessionId: string) => void
  onChanged: () => void
  onReview: () => void
  onRemove?: () => void
}) {
  const { sessionId, title, groupPause, externalLinkId } = agent
  const pause = useMutation({
    mutationFn: () => api.agentChangeGroupBotPause(channelId, teamId, sessionId),
    onSuccess: onChanged,
    onError: (error) => {
      toast.apiError(t('Could not change the pause'), error, {
        fallback: t('Check your connection and try again.'),
      })
    },
  })
  const inside = !externalLinkId && !agent.inactiveGuest

  return (
    <>
      {note && (
        <>
          <p className="px-2.5 py-1.5 text-[12px] leading-snug text-secondary">{note}</p>
          <MenuSeparator />
        </>
      )}
      {onMention && !agent.inactiveGuest && !groupPause?.paused && (
        <MenuItem
          icon={<AtSign className="size-3.5" />}
          onClick={() => onMention(title, inside ? botChip(sessionId, 'wake') : sessionId)}
        >
          {t('Call with @')}
        </MenuItem>
      )}
      {own && inside && (
        <MenuItem
          icon={<MessageCircle className="size-3.5" />}
          onClick={() =>
            void openChatWithBot(teamId, sessionId).then(onOpenSession, (error: unknown) =>
              toast.apiError(t('Could not open the chat'), error),
            )
          }
        >
          {t('Talk in private')}
        </MenuItem>
      )}
      {!externalLinkId && (
        <MenuItem icon={<Info className="size-3.5" />} onClick={() => onOpenBot(sessionId)}>
          {t('Bot details')}
        </MenuItem>
      )}
      {canManage && groupPause?.paused && (
        <MenuItem icon={<Play className="size-3.5" />} onClick={onReview}>
          {t('Review messages')}
        </MenuItem>
      )}
      {canManage && inside && groupPause?.canPause && !groupPause.paused && (
        <MenuItem
          icon={<Pause className="size-3.5" />}
          onClick={() => pause.mutate()}
        >
          <span className="block">{t('Pause in this channel')}</span>
          <span className="block text-[11px] text-tertiary">
            {t('Stays in the channel without answering')}
          </span>
        </MenuItem>
      )}
      {onRemove && (
        <>
          <MenuSeparator />
          <MenuItem icon={<UserMinus className="size-3.5" />} destructive onClick={onRemove}>
            {t('Remove from channel')}
          </MenuItem>
        </>
      )}
    </>
  )
}

/** What can be done with a person of the channel; for the viewer, leaving it. */
export function PersonMenu({
  onMention,
  onLeave,
  onRemove,
}: {
  onMention?: () => void
  onLeave?: () => void
  onRemove?: () => void
}) {
  return (
    <>
      {onMention && (
        <MenuItem icon={<AtSign className="size-3.5" />} onClick={onMention}>
          {t('Call with @')}
        </MenuItem>
      )}
      {onLeave && (
        <MenuItem icon={<LogOut className="size-3.5" />} onClick={onLeave}>
          {t('Leave chat')}
        </MenuItem>
      )}
      {onRemove && (
        <MenuItem icon={<UserMinus className="size-3.5" />} destructive onClick={onRemove}>
          {t('Remove from channel')}
        </MenuItem>
      )}
    </>
  )
}
