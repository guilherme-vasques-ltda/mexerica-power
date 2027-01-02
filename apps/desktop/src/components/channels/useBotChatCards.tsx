// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useState } from 'react'

import { isSupportReportCardPart } from '../../../shared/mexerica/support'
import { api } from '../../api'
import {
  useBotChatRequestedArtifact,
  useLatestArtifactRequest,
} from '../../mexerica/favorite-panel/botChat'
import { isImageCardPart } from '../../mexerica/images/contract'
import { isResearchCall, researchNotSetUp } from '../../mexerica/research/sources'
import { usePublishSessionArtifacts } from '../agent/artifacts/useSessionArtifacts'
import { renderCardToolPart } from '../agent/panel/cardToolParts'
import { fromPersistedMessages } from '../agent/panel/persistence'
import { useAgentSessions } from '../sidebar/agentSessions'

import type { TimelineRow } from './ChannelMessages'
import type { OpenLink } from '../agent/panel/LocalUrlChip'
import type { Message } from '../agent/panel/model'
import type { ToolPart } from '../agent/panel/parts'

/** The Bot turns read back for their cards: enough for a chat on screen. */
const TAIL = 40
const CARD_TOOLS = new Set(['render_artifact', 'render_chart', 'render_ui'])
const NONE: Message[] = []

/**
 * The artifact and chart cards a Bot showed, as lines in its chat (#5272).
 * They live in the Bot's own turns, not in its posts, so the chat reads them
 * from there for anyone who may open the Bot's Task, and publishes them under
 * the chat, whose dock opens them the way a Task's does.
 */
export function useBotChatCards(
  teamId: string,
  channelId: string,
  bot: string | undefined,
  /** The viewer may read the Bot's turns; undefined while that is being found out. */
  canRead: boolean | undefined,
  onOpen: OpenLink | undefined,
  /** The Bot is replying, so a card asked for may still come. */
  replying: boolean,
): TimelineRow[] {
  const [loaded, setLoaded] = useState<{ bot: string; messages: Message[] }>()
  // Read again whenever the Bot's turns change, however short the turn was.
  const revision = useAgentSessions(teamId).data?.find(
    (session) => session.sessionId === bot,
  )?.transcriptUpdatedAt
  // Also read again when a link asks for a panel, so an older read does not decide it.
  const asked = useLatestArtifactRequest(channelId)
  const wanted = JSON.stringify([bot, revision, asked])
  const [read, setRead] = useState<string>()

  useEffect(() => {
    if (!bot || !canRead) return
    let live = true

    api
      .agentGetConversation(bot, teamId, { tail: TAIL, runtimeState: 'omit' })
      .then((detail) => {
        if (live) setLoaded({ bot, messages: fromPersistedMessages(detail.messages) })
      })
      .catch((error: unknown) => console.warn('[bot chat] could not read the Bot’s cards', error))
      .finally(() => {
        if (live) setRead(wanted)
      })

    return () => {
      live = false
    }
  }, [teamId, bot, canRead, wanted])
  const messages = bot && canRead && loaded?.bot === bot ? loaded.messages : NONE

  usePublishSessionArtifacts(channelId, messages)
  useBotChatRequestedArtifact({
    teamId,
    channelId,
    messages,
    reading: canRead === undefined || (canRead && Boolean(bot) && read !== wanted),
    streaming: replying,
    open: onOpen,
  })
  const context = {
    teamId,
    sessionId: channelId,
    onOpen,
    now: 0,
    canReply: false,
    canApprove: false,
  }

  // A routine without a key says so on every run: only the newest offers where to add it, and none
  // once a later run had a key. In the same run, a search refused for its words says nothing of the key.
  const lastSearches = messages
    .map(({ parts }) =>
      parts.filter((part): part is ToolPart => part.type === 'tool' && isResearchCall(part)),
    )
    .findLast((searches) => searches.length > 0)
  const notSearched = lastSearches?.findLast(researchNotSetUp)

  return messages.flatMap((message) =>
    message.parts.flatMap((part) => {
      if (part.type !== 'tool') return []
      if (
        !CARD_TOOLS.has(part.toolName) &&
        !isImageCardPart(part) &&
        !isSupportReportCardPart(part) &&
        part !== notSearched
      )
        return []
      const key = `card-${part.toolCallId}`
      const card = renderCardToolPart(part, key, context)

      return card
        ? [
            {
              at: part.completedAt ?? message.createdAt ?? 0,
              key,
              // Inset past the faces on both sides, so the card lines up with the bubbles.
              node: <div className="px-[2.375rem]">{card}</div>,
            },
          ]
        : []
    }),
  )
}
