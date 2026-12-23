import type { DeviceAppCard } from '@/mexerica/device-apps/cards'

/**
 * What a card shows, for a call to read it aloud, where the card's own record keeps only its state
 * (a device app's). In memory, on the server that made it, and gone with the card: elsewhere the
 * call says only that an action of an app waits.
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
}

export const cardWords = (id: string, now = Date.now()) => {
  const card = kept.get(id)

  return card && now - card.at <= KEEP_MS ? card.words : undefined
}
