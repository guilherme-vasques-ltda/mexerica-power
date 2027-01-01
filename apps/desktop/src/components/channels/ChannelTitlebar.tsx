// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { clsx } from 'clsx'
import { Maximize2, Minimize2, Search } from 'lucide-react'

import { t } from '../../i18n'
import { peopleRevision } from '../../mexerica/channels/channel'
import { ChannelAccessLine, ChannelMembersButton } from '../../mexerica/channels/ChannelTitle'

import { ChannelHeading } from './BotDetails'
import { BotStatusPill } from './BotStatusPill'
import { IconButton } from '../ui/icon-button'

import type { useChannelSide } from '../../mexerica/channels/useChannelSide'
import type { useChannel } from './useChannel'
import type { ReactNode, RefObject } from 'react'

/** A channel's title row: its name, a Bot's status, and the people in a group chat. */
export function ChannelTitlebar({
  teamId,
  channelId,
  channel: { detail, chat, agents },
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
  externalDirect,
  members,
  onFind,
}: {
  teamId: string
  channelId: string
  channel: Pick<ReturnType<typeof useChannel>, 'detail' | 'chat' | 'agents'>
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
  externalDirect?: boolean
  /** Whether who is in the channel shows beside it. */
  members: Pick<ReturnType<typeof useChannelSide>, 'open' | 'setOpen' | 'alone' | 'toggleAlone'>
  /** Opens the search inside the conversation. */
  onFind: () => void
}) {
  const people = !bot &&
    !externalDirect &&
    detail && {
      teamId,
      channelId,
      revision: peopleRevision(detail),
    }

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
        <ChannelHeading
          teamId={teamId}
          chat={chat}
          title={title}
          visible={visible}
          detail={people && <ChannelAccessLine {...people} />}
        />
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
      {actions}
      {/* A Bot's 1:1 chat stays the two of you; a channel shows who is in it. */}
      {people && (
        <ChannelMembersButton
          {...people}
          agents={agents.length}
          open={members.open}
          onToggle={() => members.setOpen(!members.open)}
        />
      )}
      {people && (
        <IconButton
          label={t('Find in conversation')}
          shortcut="mod+f"
          icon={<Search aria-hidden />}
          onClick={onFind}
          className="titlebar-no-drag"
        />
      )}
      {people && members.toggleAlone && (
        <IconButton
          label={members.alone ? t('Leave full screen') : t('Full screen')}
          icon={members.alone ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
          onClick={members.toggleAlone}
          className="titlebar-no-drag"
        />
      )}
      {grip}
    </div>
  )
}
