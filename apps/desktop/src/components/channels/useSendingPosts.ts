import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'

import { stillSending } from './sendingPosts.ts'

import type { AgentPersistedMessage } from '../../api/agent-types'

type Posts = AgentPersistedMessage[]

const NONE: Posts = []
// Posts on their way, by person, team and chat, so a chat left and opened again still shows them.
// In memory only, and never shown to another account.
const chats = new Map<string, Posts>()
const taken = new WeakSet<AgentPersistedMessage>()
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

/** Adds or removes posts; a chat that keeps as many keeps its list, so its views do not render. */
function change(key: string, update: (posts: Posts) => Posts) {
  const posts = chats.get(key) ?? NONE
  const next = update(posts)

  if (next.length === posts.length) return
  if (next.length > 0) chats.set(key, next)
  else chats.delete(key)
  for (const listener of listeners) listener()
}

/**
 * The posts one view of a chat shows on their way, whichever view sent them: those its stored
 * messages do not have yet. One the server took before this view opened is left to the stored
 * messages: only the last ones are loaded, so an older one would stay at the end for good.
 */
export function useSendingPosts(
  { userId, teamId, channelId }: { userId: string; teamId: string; channelId: string },
  stored: Posts,
) {
  const key = JSON.stringify([userId, teamId, channelId])
  const sending = useSyncExternalStore(subscribe, () => chats.get(key) ?? NONE)
  const [old] = useState(() => new Set(sending.filter((post) => taken.has(post))))
  const pending = useMemo(() => {
    const left = stillSending(stored, sending).filter((post) => !old.has(post))

    return left.length > 0 ? left : NONE
  }, [stored, sending, old])

  useEffect(() => change(key, (posts) => stillSending(stored, posts)), [key, stored])

  return {
    pending,
    add: (post: AgentPersistedMessage) => change(key, (posts) => [...posts, post]),
    took: (post: AgentPersistedMessage) => taken.add(post),
    drop: (post: AgentPersistedMessage) =>
      change(key, (posts) => posts.filter((other) => other !== post)),
  }
}
