// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'

import { isBotRow, useAgentAvatarPicks } from '../../lib/agentAvatarChoices'
import { waitingKey } from '../../lib/agentInputRequests'
import { useAgentRuntimeStates } from '../../lib/agentRuntimeStates'
import { useAgentActivityTimes, useAgentUnreadSessions } from '../../lib/agentUnreadSessions'
import { runtimeTurnActive, runtimeBackgroundRunning } from '../../lib/runtimeExecution'
import { useClockPresentation } from '../../mexerica/clock-format/preference'
import {
  composerDraftKey,
  composerDraftRevision,
  composerTextDraftKeys,
  subscribeComposerDrafts,
} from '../agent/panel/composerDrafts'
import { botOfChannel } from '../channels/botChannel'

import { botChatRow } from './bot-status'
import { chatSidebarItem } from './chat-item'
import { nextReplyInbox } from './replyInbox'
import { RowMenuButton } from './row-menu-button'

import type { Item } from './types'
import type { AgentConversation } from '../../api'
import type { RuntimeExecution } from '../../lib/runtimeExecution'

type KidSnapshot = {
  conversation: AgentConversation
  runtimeState: RuntimeExecution | undefined
  active: boolean
}

type SessionCacheInput = {
  conversation: AgentConversation
  teamId: string
  dayKey: string
  waiting: string
  clock: ReturnType<typeof useClockPresentation>
  active: boolean
  hasDraft: boolean
  runtimeState: RuntimeExecution | undefined
  unread: boolean
  lastActiveAt: string | undefined
  picked: string | null | undefined
  parentIsBot: boolean
  pendingReply: boolean
  botId: string | undefined
  botConversation: AgentConversation | undefined
  botRuntimeState: RuntimeExecution | undefined
  kids: KidSnapshot[]
}

type SessionCacheEntry = SessionCacheInput & {
  rows: Item[]
}

type CacheState = {
  bySession: Map<string, SessionCacheEntry>
  items: Item[]
}

const EMPTY_KIDS: KidSnapshot[] = []

function sameEntry(prev: SessionCacheEntry, next: SessionCacheInput): boolean {
  if (
    prev.conversation !== next.conversation ||
    prev.teamId !== next.teamId ||
    prev.dayKey !== next.dayKey ||
    prev.waiting !== next.waiting ||
    prev.clock !== next.clock ||
    prev.active !== next.active ||
    prev.hasDraft !== next.hasDraft ||
    prev.runtimeState !== next.runtimeState ||
    prev.unread !== next.unread ||
    prev.lastActiveAt !== next.lastActiveAt ||
    prev.picked !== next.picked ||
    prev.parentIsBot !== next.parentIsBot ||
    prev.pendingReply !== next.pendingReply ||
    prev.botId !== next.botId ||
    prev.botConversation !== next.botConversation ||
    prev.botRuntimeState !== next.botRuntimeState ||
    prev.kids.length !== next.kids.length
  ) {
    return false
  }
  for (let i = 0; i < next.kids.length; i++) {
    const a = prev.kids[i]
    const b = next.kids[i]

    if (
      a.conversation !== b.conversation ||
      a.runtimeState !== b.runtimeState ||
      a.active !== b.active
    ) {
      return false
    }
  }

  return true
}

/** The sidebar's chat rows, one per conversation, with what each is doing. */
export function useChatItems({
  agentSessions,
  teamId,
  userId,
  chatShown,
  agentSessionId,
  lifecycleEnabled = false,
}: {
  agentSessions: AgentConversation[]
  teamId: string
  userId?: string
  chatShown: boolean
  agentSessionId: string | null
  lifecycleEnabled?: boolean
}): Item[] {
  const runtimeStates = useAgentRuntimeStates()
  const unreadSessions = useAgentUnreadSessions()
  const activityTimes = useAgentActivityTimes()
  const avatarPicks = useAgentAvatarPicks()
  const clock = useClockPresentation()
  const draftRevision = useSyncExternalStore(
    subscribeComposerDrafts,
    composerDraftRevision,
    composerDraftRevision,
  )
  const draftKeys = useMemo(
    () => composerTextDraftKeys(userId, teamId),
    // A local write or a storage event changes the inputs to the index.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [userId, teamId, draftRevision],
  )
  const openId = chatShown ? (agentSessionId ?? undefined) : undefined
  const previousUnread = useRef(unreadSessions)
  const previousWorking = useRef<ReadonlySet<string>>(new Set())
  const [pendingReplies, setPendingReplies] = useState<ReadonlySet<string>>(new Set())
  const [cacheState, setCacheState] = useState<CacheState>(() => ({
    bySession: new Map(),
    items: [],
  }))

  useEffect(() => {
    const working = new Set(
      agentSessions
        .filter((conversation) => {
          const state = runtimeStates.get(conversation.sessionId) ?? conversation.runtimeState

          return (
            runtimeTurnActive(state) ||
            runtimeBackgroundRunning(state) ||
            Boolean(conversation.activeRun)
          )
        })
        .map((conversation) => conversation.sessionId),
    )
    const beforeUnread = previousUnread.current

    previousUnread.current = unreadSessions
    const before = previousWorking.current

    previousWorking.current = working
    setPendingReplies((pending) => {
      const next = nextReplyInbox(pending, before, working, openId, beforeUnread)

      return next.size === pending.size && [...next].every((id) => pending.has(id)) ? pending : next
    })
  }, [agentSessions, runtimeStates, openId, unreadSessions])

  const byId = new Map(agentSessions.map((conversation) => [conversation.sessionId, conversation]))
  const kidsOf = new Map<string, AgentConversation[]>()

  // A Bot is never listed as a sub-agent under another Bot's chat; it has a row of its own.
  for (const conversation of agentSessions)
    if (
      conversation.parentSessionId &&
      !isBotRow(conversation, avatarPicks.get(conversation.sessionId))
    )
      kidsOf.set(conversation.parentSessionId, [
        ...(kidsOf.get(conversation.parentSessionId) ?? []),
        conversation,
      ])

  const dayKey = new Date().toDateString()
  const waiting = waitingKey(agentSessions)
  const nextBySession = new Map<string, SessionCacheEntry>()
  const nextItems: Item[] = []
  let changed = agentSessions.length !== cacheState.bySession.size

  for (const conversation of agentSessions) {
    const unread = unreadSessions.has(conversation.sessionId)
    const active = chatShown && agentSessionId === conversation.sessionId
    const hasDraft =
      !active &&
      Boolean(conversation.title?.trim()) &&
      draftKeys.has(composerDraftKey(teamId, conversation.sessionId))
    const runtimeState = runtimeStates.get(conversation.sessionId)
    const lastActiveAt = activityTimes.get(conversation.sessionId) ?? conversation.lastActiveAt
    const picked = avatarPicks.get(conversation.sessionId)
    const parent = conversation.parentSessionId ? byId.get(conversation.parentSessionId) : undefined
    const parentIsBot = Boolean(parent && isBotRow(parent, avatarPicks.get(parent.sessionId)))
    const pendingReply = pendingReplies.has(conversation.sessionId)
    // A Bot's chat, or a Bot with no chat yet in its own row: both show the Bot's work alike.
    const botId =
      conversation.kind === 'channel'
        ? botOfChannel(conversation)
        : isBotRow(conversation, picked)
          ? conversation.sessionId
          : undefined
    const botConversation = botId ? byId.get(botId) : undefined
    const botRuntimeState = botId ? runtimeStates.get(botId) : undefined
    const rawKids = botId ? kidsOf.get(botId) : undefined
    const kids: KidSnapshot[] =
      rawKids && rawKids.length > 0
        ? rawKids.map((kid) => ({
            conversation: kid,
            runtimeState: runtimeStates.get(kid.sessionId),
            active: openId === kid.sessionId,
          }))
        : EMPTY_KIDS
    const nextInput: SessionCacheInput = {
      conversation,
      teamId,
      dayKey,
      waiting,
      clock,
      active,
      hasDraft,
      runtimeState,
      unread,
      lastActiveAt,
      picked,
      parentIsBot,
      pendingReply,
      botId,
      botConversation,
      botRuntimeState,
      kids,
    }
    const cached = cacheState.bySession.get(conversation.sessionId)

    if (cached && sameEntry(cached, nextInput)) {
      nextBySession.set(conversation.sessionId, cached)
      nextItems.push(...cached.rows)
      continue
    }

    const item = chatSidebarItem({
      conversation: { ...conversation, lastActiveAt },
      teamId,
      active,
      hasDraft,
      runtimeState,
      unread,
      picked,
      lifecycleEnabled,
    })
    // A menu rather than a one-click archive: a stray click only opens it.
    const row = {
      ...item,
      // A Bot's sub-agents show no status on it when it is folded: only its face says it works.
      ...(parentIsBot && { foldedStatus: undefined }),
      ...(pendingReply && { taskState: 'attention' as const }),
      actions: <RowMenuButton title={item.label} />,
    }
    let rows: Item[]

    if (!botId) {
      rows = [row]
    } else {
      rows = [
        botChatRow({
          faces: conversation.faces,
          chat: row,
          bot: botConversation && { conversation: botConversation, runtimeState: botRuntimeState },
          kids: kids.map(({ conversation: kid, runtimeState: kidState }) => ({
            conversation: kid,
            runtimeState: kidState,
          })),
          unread,
        }),
      ]
    }

    nextBySession.set(conversation.sessionId, { ...nextInput, rows })
    nextItems.push(...rows)
    changed = true
  }

  const itemsChanged =
    changed ||
    nextItems.length !== cacheState.items.length ||
    nextItems.some((item, i) => item !== cacheState.items[i])

  if (itemsChanged) {
    setCacheState({ bySession: nextBySession, items: nextItems })

    return nextItems
  }

  return cacheState.items
}
