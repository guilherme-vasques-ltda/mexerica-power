import clsx from 'clsx'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useId } from 'react'

import { SESSION_DRAG_TYPE } from '../../../app/workspace/splitLayout'
import { composerDraftKey } from '../../../components/agent/panel/composerDrafts'
import { useComposerTextDraftKeys } from '../../../components/agent/panel/useComposerTextDraftKeys'
import { ChatIcon } from '../../../components/channels/channelParts'
import { setRowDragImage } from '../../../components/sidebar/rowDragImage'
import { StatusDot } from '../../../components/ui/status-dot'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { locale, t } from '../../../i18n'
import { waitingInputRequests } from '../../../lib/agentInputRequests'
import { useAgentUnreadSessions } from '../../../lib/agentUnreadSessions'
import { listsAsChannel } from '../channel'
import { ChannelMark } from '../ChannelMark'

import { NewChannelMenu } from './NewChannelMenu'

import type { AgentConversation } from '../../../api/agent-types'

type News = 'waiting' | 'unread' | undefined

const nameOf = (channel: AgentConversation) =>
  channel.title || channel.firstMessage || t('New Group Chat')

/** What a channel has for the viewer: something only they can answer comes before something to read. */
function newsOf(channel: AgentConversation, unread: ReadonlySet<string>): News {
  if (waitingInputRequests(channel).length > 0 || channel.signInRequest) return 'waiting'

  return unread.has(channel.sessionId) ? 'unread' : undefined
}

function NewsDot({ news }: { news: News }) {
  if (!news) return null

  return (
    <StatusDot
      tone="unread"
      label={news === 'waiting' ? t('Needs your input') : t('Unread reply')}
    />
  )
}

/**
 * Channels beside the Agents: the pinned first, then by name, so a channel stays where the eye left it while its dot says
 * there is news. Folded, the title carries the dot for the rows it hides.
 */
export function ChannelsSection({
  teamId,
  conversations,
  openId,
  onOpen,
  onMenu,
  pinned,
  collapsed,
  onToggle,
}: {
  teamId: string
  /** The conversations the side lists; the section takes the channels among them. */
  conversations: readonly AgentConversation[]
  openId?: string | null
  onOpen: (sessionId: string) => void
  /** The row's own menu, asked for with the pointer or the keyboard. */
  onMenu?: (conversation: AgentConversation, at: { x: number; y: number }) => void
  /** The channels the person pinned, which come first. */
  pinned?: ReadonlySet<string>
  collapsed: boolean
  onToggle: () => void
}) {
  const id = useId()
  const unread = useAgentUnreadSessions()
  const drafts = useComposerTextDraftKeys(useCurrentUser()?.id, teamId)
  const order = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' })
  const channels = conversations
    .filter(listsAsChannel)
    .map((channel) => ({ channel, name: nameOf(channel), news: newsOf(channel, unread) }))
    .toSorted(
      (a, b) =>
        Number(pinned?.has(b.channel.sessionId) ?? false) -
          Number(pinned?.has(a.channel.sessionId) ?? false) || order.compare(a.name, b.name),
    )
  const hidden = collapsed ? channels.map(({ news }) => news) : []
  const Chevron = collapsed ? ChevronRight : ChevronDown

  return (
    <section aria-labelledby={id} data-channels-section className="mb-4">
      <div className="flex h-8 items-center">
        <button
          type="button"
          aria-expanded={!collapsed}
          onClick={onToggle}
          className="group/title flex min-w-0 flex-1 items-center gap-1.5 rounded-lg px-2 py-1 text-start outline-none focus-visible:ring-1 focus-visible:ring-line-focus"
        >
          <span id={id} className="truncate text-[14px] font-bold text-main">
            {t('Channels')}
          </span>
          <Chevron
            aria-hidden
            className={clsx(
              'size-3 shrink-0 text-tertiary',
              collapsed
                ? 'rtl:-scale-x-100'
                : 'opacity-0 group-hover/title:opacity-100 group-focus-visible/title:opacity-100',
            )}
          />
          <NewsDot news={hidden.find((news) => news === 'waiting') ?? hidden.find(Boolean)} />
        </button>
        <NewChannelMenu teamId={teamId} titleId={id} onOpen={onOpen} />
      </div>
      {!collapsed &&
        (channels.length === 0 ? (
          <p className="px-2 py-1 text-[12px] text-tertiary">{t('No channels yet.')}</p>
        ) : (
          <ul className="space-y-0.5 pt-0.5">
            {channels.map(({ channel, name, news }) => {
              const active = channel.sessionId === openId
              const draft = !active && drafts.has(composerDraftKey(teamId, channel.sessionId))

              return (
                <li key={channel.sessionId}>
                  <button
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    data-unread-target={!active && news === 'unread' ? '' : undefined}
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = 'copyMove'
                      event.dataTransfer.setData(
                        SESSION_DRAG_TYPE,
                        JSON.stringify({ sessionId: channel.sessionId, teamId }),
                      )
                      setRowDragImage(event, event.currentTarget, name)
                    }}
                    onClick={() => onOpen(channel.sessionId)}
                    onContextMenu={(event) => {
                      if (!onMenu) return
                      event.preventDefault()
                      onMenu(channel, { x: event.clientX, y: event.clientY })
                    }}
                    className={clsx(
                      'flex h-8 w-full items-center gap-2 rounded-lg px-2 text-start outline-none',
                      'hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus',
                      active && 'bg-state-selected',
                    )}
                  >
                    <span className="flex size-[18px] shrink-0 items-center justify-center text-tertiary">
                      {channel.groupPhoto ? (
                        <ChatIcon
                          faces={channel.faces}
                          groupPhoto={channel.groupPhoto}
                          title={name}
                          size={18}
                        />
                      ) : (
                        <ChannelMark size={16} />
                      )}
                    </span>
                    <bdi
                      title={name}
                      className={clsx(
                        'min-w-0 flex-1 truncate text-[14px] text-main',
                        news ? 'font-semibold' : 'font-medium',
                      )}
                    >
                      {name}
                    </bdi>
                    {draft && news !== 'waiting' && (
                      <span className="shrink-0 text-[11px] text-tertiary">{t('Draft')}</span>
                    )}
                    <NewsDot news={news} />
                  </button>
                </li>
              )
            })}
          </ul>
        ))}
    </section>
  )
}
