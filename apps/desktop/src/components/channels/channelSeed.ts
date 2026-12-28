import { useSyncExternalStore } from 'react'

import type { ComposerQuote } from '../../mexerica/chat-quote/contract.ts'
import type { AgentPromptSeed } from '../agent/panel/model.ts'

export type ChannelSeed = AgentPromptSeed & {
  /** A message that failed. Sent again unchanged, it is the same post and the same reply. */
  unsent?: { key: string; id: string; reply?: ComposerQuote }
}

export type CarriedSeed = Pick<ChannelSeed, 'filePaths' | 'mentions' | 'unsent'>

// Text waiting for a chat's composer, oldest first: from a page that opens the chat, or messages
// that failed. In memory only: every account change reloads the window, so no other account sees it.
const seeds = new Map<string, ChannelSeed[]>()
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
  { append, ...carried }: CarriedSeed & { append?: boolean } = {},
) {
  count += 1
  const seed: ChannelSeed = {
    ...carried,
    text,
    mode: 'text',
    replace: !append,
    nonce: Date.now() * 1000 + count,
  }

  seeds.set(channelId, append ? [...(seeds.get(channelId) ?? []), seed] : [seed])
  changed()
}

export function channelSeed(channelId: string): ChannelSeed | null {
  return seeds.get(channelId)?.[0] ?? null
}

export function consumeChannelSeed(channelId: string) {
  const rest = seeds.get(channelId)?.slice(1)

  if (!rest) return
  if (rest.length > 0) seeds.set(channelId, rest)
  else seeds.delete(channelId)
  changed()
}

export function useChannelSeed(channelId: string): ChannelSeed | null {
  return useSyncExternalStore(subscribe, () => channelSeed(channelId))
}
