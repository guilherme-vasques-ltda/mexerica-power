import { useSyncExternalStore } from 'react'

import type { AgentMessageReply } from '../../api/mention-types'
import type { AgentPromptSeed } from '../agent/panel/model.ts'

// Text waiting for a chat's composer, put there by a page that opens the chat.
const seeds = new Map<string, AgentPromptSeed>()
const listeners = new Set<() => void>()
let count = 0

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

function changed() {
  for (const listener of listeners) listener()
}

/** Fills the composer when it shows. Append preserves its draft; nothing is sent. */
export function seedChannelComposer(
  channelId: string,
  text: string,
  options?: { append?: boolean },
) {
  count += 1
  seeds.set(channelId, {
    text,
    mode: 'text',
    replace: !options?.append,
    nonce: Date.now() * 1000 + count,
  })
  changed()
}

export function channelSeed(channelId: string): AgentPromptSeed | null {
  return seeds.get(channelId) ?? null
}

export function consumeChannelSeed(channelId: string) {
  if (seeds.delete(channelId)) changed()
}

export function useChannelSeed(channelId: string): AgentPromptSeed | null {
  return useSyncExternalStore(subscribe, () => channelSeed(channelId))
}

type FailedPost = { seed: AgentPromptSeed; key: string; id: string; reply?: AgentMessageReply }
const failedPosts = new Map<string, FailedPost[]>()

/** Keep a failed send available when its channel pane is reopened. */
export function restoreFailedChannelPost(
  scope: string,
  post: Omit<FailedPost, 'seed'> & { seed: Omit<AgentPromptSeed, 'nonce'> },
) {
  const seed = { ...post.seed, nonce: Date.now() * 1000 + ++count }
  const queued = failedPosts.get(scope) ?? []

  failedPosts.set(scope, [...queued, { ...post, seed }])
  changed()
}

export function consumeFailedChannelPost(scope: string) {
  const queued = failedPosts.get(scope)

  if (!queued?.length) return
  if (queued.length === 1) failedPosts.delete(scope)
  else failedPosts.set(scope, queued.slice(1))
  changed()
}

export function useFailedChannelPost(scope: string) {
  return useSyncExternalStore(subscribe, () => failedPosts.get(scope)?.[0])
}
