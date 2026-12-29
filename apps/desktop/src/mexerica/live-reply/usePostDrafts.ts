import { useEffect, useMemo, useSyncExternalStore } from 'react'

import { draftId, postDrafts, postsOf, shownDraft } from './postDrafts'
import { useLiveReplyEnabled } from './preference'

import type { AgentPersistedMessage, ChannelAgent } from '../../api'

// The post is read as it goes out; a draft still here this long after it ended has the chat read.
const LOOK_MS = 1_500
let listening = false

function subscribe(listener: () => void) {
  if (!listening) {
    listening = true
    window.api.onAgentPostDraft((event) => postDrafts.apply(event))
  }

  return postDrafts.subscribe(listener)
}

/**
 * The chat's messages with the post its Bot is writing at the end, for its owner's eyes in this
 * chat alone. Each draft gives way to the stored post, which keeps its row.
 */
export function usePostDrafts(
  channelId: string,
  bot: string | undefined,
  stored: AgentPersistedMessage[],
  messages: AgentPersistedMessage[],
  agents: ChannelAgent[] | null,
  refresh: () => void,
): AgentPersistedMessage[] {
  const enabled = useLiveReplyEnabled()
  const live = useSyncExternalStore(subscribe, () => postDrafts.of(channelId))
  const agent = agents?.find((other) => other.sessionId === bot)
  const posts = useMemo(() => postsOf(live, stored, bot ?? ''), [live, stored, bot])

  useEffect(() => {
    for (const draft of posts.keys()) postDrafts.remove(draft)
    const ended = live.flatMap(({ id, settledAt }) =>
      settledAt && !posts.has(id) ? settledAt : [],
    )

    if (!ended.length) return
    const timer = setTimeout(refresh, Math.max(...ended) + LOOK_MS - Date.now())

    return () => clearTimeout(timer)
  }, [live, posts, refresh])

  return useMemo(() => {
    const writing = bot && enabled ? live.filter((draft) => !posts.has(draft.id)) : []

    if (!writing.length) return messages

    return [
      ...messages,
      ...writing.flatMap((draft) => {
        const text = shownDraft(draft.text)

        return text.trim() ? [draftMessage(draftId(draft), text, draft.startedAt, bot!, agent)] : []
      }),
    ]
  }, [messages, live, posts, bot, enabled, agent])
}

const draftMessage = (
  id: string,
  text: string,
  at: number,
  bot: string,
  agent: ChannelAgent | undefined,
): AgentPersistedMessage => ({
  id,
  role: 'user',
  parts: [{ type: 'text', text }],
  metadata: {
    version: 1,
    source: 'agent.thread',
    sender: {
      type: 'agent',
      id: bot,
      displayName: agent?.title ?? '',
      ...(agent?.provider ? { agentRuntime: agent.provider } : {}),
    },
    sentAt: new Date(at).toISOString(),
  },
})
