import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'

import { createPostDrafts, draftId, postsOf, shownDraft } from './postDrafts'

import type { AgentPersistedMessage, ChannelAgent } from '../../api'

const drafts = createPostDrafts()
// The row each post took over from its draft, by post id.
const rows = new Map<string, string>()
let listening = false

function subscribe(listener: () => void) {
  if (!listening) {
    listening = true
    window.api.onAgentPostDraft((event) => drafts.apply(event))
  }

  return drafts.subscribe(listener)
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
) {
  const live = useSyncExternalStore(subscribe, () => drafts.of(channelId))
  const last = stored.at(-1)?.id
  const agent = agents?.find((other) => other.sessionId === bot)
  const posts = useMemo(() => postsOf(live, stored, bot ?? ''), [live, stored, bot])

  useEffect(() => {
    drafts.heard(channelId, last)
    for (const [draft, post] of posts) {
      rows.set(post, draft)
      drafts.remove(draft)
    }
  }, [channelId, last, posts])

  const shown = useMemo(() => {
    const writing = bot ? live.filter((draft) => !posts.has(draft.id)) : []

    if (!writing.length) return messages

    return [
      ...messages,
      ...writing.flatMap((draft) => {
        const text = shownDraft(draft.text)

        return text.trim() ? [draftMessage(draftId(draft), text, draft.startedAt, bot!, agent)] : []
      }),
    ]
  }, [messages, live, posts, bot, agent])

  const rowKey = useCallback(
    (messageId: string) => {
      const draft = rows.get(messageId) ?? [...posts].find(([, post]) => post === messageId)?.[0]

      return draft ? draftId({ id: draft }) : messageId
    },
    [posts],
  )

  return { messages: shown, rowKey }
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
