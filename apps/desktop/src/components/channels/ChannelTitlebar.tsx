// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { clsx } from 'clsx'

import { t } from '../../i18n'
import { SessionParticipants } from '../agent/SessionParticipants'

import { ChannelHeading } from './BotDetails'
import { BotStatusPill } from './BotStatusPill'

import type { useChannel } from './useChannel'
import type { UserInfo } from '../../types'
import type { ReactNode, RefObject } from 'react'

/** A channel's title row: its name, a Bot's status, and the people in a group chat. */
export function ChannelTitlebar({
  teamId,
  channelId,
  user,
  channel: { detail, chat, agents, refresh },
  title,
  bot,
  visible,
  dockOpen,
  grip,
  leading,
  actions,
  className,
  scrollRef,
  onOpenTask,
  onOpenNuphosLink,
  onOpenComputers,
  externalDirect,
}: {
  teamId: string
  channelId: string
  user: UserInfo
  channel: Pick<ReturnType<typeof useChannel>, 'detail' | 'chat' | 'agents' | 'refresh'>
  title: string
  bot?: string
  visible: boolean
  dockOpen: boolean
  grip?: ReactNode
  leading?: ReactNode
  /** Buttons on the right of the title row, before the grip. */
  actions?: ReactNode
  className?: string
  /** The transcript the status pill scrolls to a Bot's question. */
  scrollRef: RefObject<HTMLDivElement | null>
  onOpenTask?: (sessionId: string) => void
  onOpenNuphosLink?: (href: string, beside?: boolean) => boolean
  onOpenComputers?: () => void
  externalDirect?: boolean
}) {
  return (
    <div
      className={clsx(
        'workspace-agent-titlebar sheet-titlebar-row relative flex flex-shrink-0 items-center gap-2 pl-3',
        className,
        // The dock toggle stays at the physical right edge in both directions.
        dockOpen ? 'pr-3' : 'pr-[var(--dock-toggle-pad)]',
      )}
    >
      {leading}
      <div className="titlebar-drag flex min-w-0 flex-1 self-stretch items-center gap-2 overflow-hidden text-[13px] font-medium text-secondary">
        <ChannelHeading teamId={teamId} chat={chat} title={title} visible={visible} />
        {bot && agents.some((agent) => agent.sessionId === bot && agent.inactiveGuest) ? (
          <span className="text-[12px] text-tertiary">
            {t('Inactive')} · {t('Private')}
          </span>
        ) : (
          <BotStatusPill
            teamId={teamId}
            botId={bot}
            channelId={channelId}
            chat={scrollRef}
            onOpenTask={onOpenTask}
            onOpenLink={onOpenNuphosLink}
          />
        )}
      </div>
      {/* A Bot's 1:1 chat stays the two of you; a group chat starts from "+" on Bots. */}
      {!bot && !externalDirect && (
        <SessionParticipants
          key={channelId}
          sessionId={channelId}
          teamId={teamId}
          currentUserId={user.id}
          canManage={detail?.isOwner === true || detail?.canManage === true}
          onOpenComputers={onOpenComputers}
          channel={
            detail
              ? {
                  agents,
                  ownerId: detail.owner?.id ?? (detail.isOwner ? user.id : ''),
                  onAgentsChange: refresh,
                }
              : undefined
          }
        />
      )}
      {actions}
      {grip}
    </div>
  )
}
