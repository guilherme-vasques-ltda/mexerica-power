import { keepShared, readShared } from '@/mexerica/shared-memory'

import type { DeviceAppCard } from '@/mexerica/device-apps/cards'

/**
 * What a card shows, for a call to read it aloud, where the card's own record keeps only its state
 * (a device app's). Kept for a while, for a call on any server, and
 * gone with the card: without it the call says only that an action of an app waits.
 */

const KEEP_MS = 10 * 60_000
const MAX_CARDS = 1_000
const kept = new Map<string, { words: DeviceAppCard; at: number }>()

export function rememberCardWords(id: string, words: DeviceAppCard, now = Date.now()) {
  for (const [old, { at }] of kept) {
    if (now - at <= KEEP_MS && kept.size < MAX_CARDS) break
    kept.delete(old)
  }
  kept.set(id, { words, at: now })
  void keepShared(`card-words:${id}`, words, KEEP_MS)
}

export const cardWords = async (id: string, now = Date.now()) => {
  const card = kept.get(id)

  if (card) return now - card.at <= KEEP_MS ? card.words : undefined

  return (await readShared<DeviceAppCard>(`card-words:${id}`)) ?? undefined
}
