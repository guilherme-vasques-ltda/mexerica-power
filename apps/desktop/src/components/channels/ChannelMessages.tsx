// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; the draft's row adds its lines */
import { Pause } from 'lucide-react'
import { Fragment, useCallback, useMemo, useState } from 'react'

import { useStableCallback } from '../../hooks/useStableCallback'
import { t } from '../../i18n'
import { showBotTrigger } from '../../lib/botDetailsPanel'
import { usePostMarks } from '../../mexerica/chat/rewind/usePostMarks'
import { useClockPresentation } from '../../mexerica/clock-format/preference'
import { readableRefText } from '../../mexerica/entity-refs/text'
import { UnreadFromHere } from '../../mexerica/mark-unread/UnreadFromHere'
import { PassedTurnLine } from '../../mexerica/guest-bot/GuestBot'
import { guestFailureRows } from '../../mexerica/guest-bot/guestFailure'
import { isPostDraft } from '../../mexerica/live-reply/postDrafts'
import { useTakeHome } from '../../mexerica/notebooks/useTakeHome'
import { useChannelLocalVideo } from '../../mexerica/video-attachments/useChannelLocalVideo'
import { copyTransferImage } from '../agent/panel/copyTransferImage'
import { renderAtlasMentionLink, renderMemberMentionLink } from '../agent/panel/messageInlineLinks'
import { AGENT_MENTION } from '../agent/panel/messageMentionText'
import { parseMessageMetadata } from '../agent/panel/messageMetadata'
import { DEFERRED_MESSAGE_STYLE } from '../agent/panel/status'
import { useAgentLinks } from '../agent/panel/useAgentLinks'
import { ContextMenu } from '../ContextMenu'

import { ChannelMessage } from './ChannelPost'
import { endsInboxAnswer, replyTo, textOf } from './channelReply'
import { Typing } from './ChannelTyping'
import { sentSinceOpening, startsTimeGap, timeGapLabel } from './chatTime'
import { entityRefOfHref } from './entityRefParts'
import { EntityChip } from './EntityRefs'
import { EntitySheet } from './EntitySheet'
import { useOpenAtPost } from './postJump'
import { postMenuItems } from './postMenu'
import { useRecentPosts } from './useRecentPosts'

import type {
  AgentMessageReply,
  AgentPersistedMessage,
  AgentTimelineEvent,
  ChannelAgent,
} from '../../api'
import type { Entity } from './EntityRefs'
import type { PostMenu } from './postMenu'
import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react'

/** Who posted: the sender's id, so consecutive posts from one sender form a run. */
const senderOf = (message: AgentPersistedMessage) =>
  parseMessageMetadata(message.metadata)?.sender.id

/** A line from the chat itself: its loop guard paused agents. */
function Notice({ event }: { event: AgentTimelineEvent }) {
  return (
    <div className="flex items-center gap-3 py-1">
      <span className="h-px flex-1 bg-surface-sunken" />
      <span className="flex items-center gap-1.5 rounded-full border border-line-control/60 bg-main px-3 py-1 text-[12px] text-secondary">
        <Pause className="h-3 w-3 shrink-0 text-warning" strokeWidth={2.5} />
        {t(
          'Bots paused after {count} replies to each other. They pick up again when someone posts.',
          { count: event.turns ?? 10 },
        )}
      </span>
      <span className="h-px flex-1 bg-surface-sunken" />
    </div>
  )
}

/** A line placed in the chat by its time, beside the posts. */
export type TimelineRow = { at: number; key: string; node: ReactNode }

const stamp = (value: string | undefined) => Date.parse(value ?? '') || 0
const postedAt = (message: AgentPersistedMessage) =>
  stamp(parseMessageMetadata(message.metadata)?.sentAt ?? message.createdAt)

/** Copying the image under the pointer, when the right-click landed on a chat image. */
function copyImageAction(
  target: EventTarget,
  teamId: string,
  channelId: string,
): (() => void) | undefined {
  if (!(target instanceof Element)) return
  const thumbnail = target.closest<HTMLElement>('[data-transfer-file-id]')

  if (!thumbnail) return
  const {
    transferGroupId: groupId,
    transferFileId: fileId,
    transferContentType: contentType,
  } = thumbnail.dataset

  if (!groupId || !fileId) return
  const fileName = thumbnail.querySelector('img')?.alt ?? ''

  return () => void copyTransferImage({ teamId, channelId, groupId, fileId, fileName, contentType })
}

export function ChannelMessages({
  messages,
  events,
  agents,
  viewerId,
  teamId,
  onOpenBot,
  onOpenNuphosLink,
  channelId,
  onReply,
  extraRows = [],
  fallbackBot,
  rowKey = (id) => id,
}: {
  messages: AgentPersistedMessage[]
  events: AgentTimelineEvent[]
  agents: ChannelAgent[]
  viewerId: string
  teamId: string
  onOpenBot: (botId: string) => void
  onOpenNuphosLink?: (href: string, beside?: boolean) => boolean
  channelId: string
  /** Replies to a post; absent where the viewer cannot post. */
  onReply?: (reply: AgentMessageReply) => void
  /** Other lines in the timeline, such as the questions a Bot's chat waits on. */
  extraRows?: TimelineRow[]
  /** Compact fallback indicator when a 1:1 Bot or its sub-Task runs without another chat indicator. */
  fallbackBot?: ChannelAgent
  /** A post keeps the row its draft was drawn in, so it takes the draft's place without a jump. */
  rowKey?: (messageId: string) => string
}) {
  useClockPresentation()
  const renderAgentLink = useAgentLinks(teamId, onOpenNuphosLink)
  const localVideo = useChannelLocalVideo(teamId, channelId, messages.at(-1)?.id, viewerId)

  useOpenAtPost(channelId)
  // A to-do or Inbox card a post names opens over the chat.
  const [sheet, setSheet] = useState<Entity | null>(null)
  const openTask = useCallback(
    (sessionId: string) => onOpenNuphosLink?.(`/teams/${teamId}/agent/${sessionId}`),
    [teamId, onOpenNuphosLink],
  )
  // Schedules and conversations are places: they open where they live.
  const openEntity = useCallback(
    (entity: Entity) => {
      const { sessionId } = entity.target

      if (entity.kind === 'thread') openTask(entity.id)
      else if (entity.kind !== 'trigger') setSheet(entity)
      else if (sessionId) {
        openTask(sessionId)
        showBotTrigger(sessionId, entity.id)
      }
    },
    [openTask],
  )
  // One function across renders: a new one makes every post rebuild its text,
  // which drops a selection the reader is dragging.
  const renderLink = useCallback(
    (href: string, children: ReactNode) => {
      const entity = entityRefOfHref(href)

      return (
        (entity && (
          <EntityChip teamId={teamId} entity={entity} onOpen={openEntity}>
            {children}
          </EntityChip>
        )) ??
        renderMemberMentionLink(href, children, teamId) ??
        renderAtlasMentionLink(href, children, onOpenNuphosLink) ??
        renderAgentLink(href, children)
      )
    },
    [teamId, renderAgentLink, onOpenNuphosLink, openEntity],
  )
  const agentMentions = useMemo(
    () =>
      agents.flatMap((agent) =>
        agent.title ? [{ id: AGENT_MENTION + agent.sessionId, displayName: agent.title }] : [],
      ),
    [agents],
  )
  const links = useMemo(
    () => ({
      channelId,
      renderLink,
      onOpenEntity: openEntity,
      onLinkClick: onOpenNuphosLink,
      agentMentions,
    }),
    [channelId, renderLink, openEntity, onOpenNuphosLink, agentMentions],
  )
  // What was here on opening stays put; only posts that arrive later spring in.
  const [openedAt] = useState(Date.now)
  // A post's right-click menu: what it can copy, and the reply it would start.
  const [menu, setMenu] = useState<(PostMenu & { x: number; y: number; messageId: string }) | null>(
    null,
  )
  const takeHome = useTakeHome(teamId, viewerId, channelId, Boolean(menu))
  // A post of files alone, in a chat the viewer cannot reply in, has nothing to offer.
  const menuItems = menu
    ? postMenuItems({ ...menu, takeHome: takeHome(menu.messageId) }, onReply)
    : []
  const { from, showEarlier } = useRecentPosts(messages, channelId)
  const marks = usePostMarks(channelId, viewerId)
  const handleReply = useStableCallback((message: AgentPersistedMessage) => {
    const reply = replyTo(message)

    if (reply) onReply?.(reply)
  })
  const handleMenu = useStableCallback(
    (event: ReactMouseEvent, message: AgentPersistedMessage, selection: string) => {
      const reply = onReply && replyTo(message)
      const copyImage = copyImageAction(event.target, teamId, channelId)

      setMenu({
        x: event.clientX,
        y: event.clientY,
        messageId: message.id,
        marking: marks.menuItems(message),
        selection,
        text: readableRefText(textOf(message)),
        ...(reply ? { reply } : {}),
        ...(copyImage ? { copyImage } : {}),
      })
    },
  )
  // Posts and timeline lines in the order they happened.
  const rows: TimelineRow[] = [
    ...messages.slice(from).map((message, shown) => {
      const i = from + shown
      const at = postedAt(message)
      const isLast = i === messages.length - 1
      // A time above the post starts a new run, as in iMessage.
      const gap = startsTimeGap(at, i > 0 ? postedAt(messages[i - 1]!) : undefined)

      return {
        at,
        key: rowKey(message.id),
        node: (
          <>
            {gap && (
              <div className="pt-2 text-center text-[11px] text-tertiary tabular-nums">
                {timeGapLabel(at)}
              </div>
            )}
            <UnreadFromHere sessionId={channelId} messageId={message.id} />
            <PassedTurnLine messages={messages} index={i} />
            <div
              // A post still being written takes no click, focus or reply.
              inert={isPostDraft(message.id)}
              style={isLast ? undefined : DEFERRED_MESSAGE_STYLE}
            >
              <ChannelMessage
                message={message}
                at={at}
                first={gap || i === 0 || senderOf(messages[i - 1]!) !== senderOf(message)}
                fresh={sentSinceOpening(at, openedAt)}
                viewerId={viewerId}
                teamId={teamId}
                links={links}
                onOpenBot={onOpenBot}
                answeredInInbox={endsInboxAnswer(messages, i)}
                onMenu={handleMenu}
                onReply={onReply ? handleReply : undefined}
              />
              {localVideo(message.id, senderOf(message))}
            </div>
            {marks.notice(message.id)}
          </>
        ),
      }
    }),
    ...events
      .filter((event) => event.kind === 'agents_paused')
      .filter((event) => from === 0 || stamp(event.at) >= postedAt(messages[from]!))
      .map((event) => ({
        at: stamp(event.at),
        key: `event-${event.kind}-${event.at}`,
        node: <Notice event={event} />,
      })),
    ...guestFailureRows(events, agents),
    ...extraRows,
  ].sort((a, b) => a.at - b.at)

  return (
    <div className="flex flex-col gap-3">
      {from > 0 && (
        // Read by SessionFindBar: part of the chat is not in the DOM.
        <div data-earlier-messages className="flex justify-center py-1 text-[11.5px] text-tertiary">
          <button type="button" onClick={showEarlier} className="hover:text-main transition-colors">
            {t('Load earlier messages')}
          </button>
        </div>
      )}
      {rows.map((row) => (
        <Fragment key={row.key}>{row.node}</Fragment>
      ))}
      <Typing {...{ agents, channelId, fallbackBot, messages }} canReply={Boolean(onReply)} />
      {sheet && (
        <EntitySheet
          teamId={teamId}
          entity={sheet}
          onClose={() => setSheet(null)}
          onOpenTask={openTask}
        />
      )}
      {menuItems.length > 0 && menu && (
        <ContextMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)} items={menuItems} />
      )}
    </div>
  )
}
