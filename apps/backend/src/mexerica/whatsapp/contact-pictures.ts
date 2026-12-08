import type { NumberStore, WhatsappNumber } from './numbers'

/** How long a picture, or knowing there is none, is kept before WhatsApp is asked again. */
export const PICTURE_TTL_MS = 6 * 60 * 60_000
const MAX_KEPT = 2000
/** A small preview in base64; anything longer is not a picture the bridge would send. */
const MAX_IMAGE_CHARS = 400_000
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/

export type PictureDeps = {
  numbers: Pick<NumberStore, 'get'>
  /** The chat of one of the bot's contacts as its owner may see it; null once deleted or cleared. */
  chatOf: (botId: string, contactId: string) => Promise<string | null>
  /** Asks the bridge; throws when it cannot answer now, so nothing is remembered. */
  fetch: (number: WhatsappNumber, chat: string) => Promise<unknown>
  now?: () => number
}

/** The base64 image of a bridge's answer, or null for none or anything else. */
export function pictureOf(answer: unknown): string | null {
  const image = (answer as { image?: unknown } | null)?.image

  return typeof image === 'string' && image.length <= MAX_IMAGE_CHARS && BASE64.test(image)
    ? image
    : null
}

/**
 * Contacts' profile pictures for the owner's screens only: never stored, never given to the bot,
 * and WhatsApp's address for them never leaves the bridge. Kept in this server's memory a few
 * hours, and shown only while the contact still is one the owner can see, so a deleted
 * conversation or a cleared inbox shows none.
 */
export function contactPictures(deps: PictureDeps) {
  const kept = new Map<string, { image: string | null; at: number }>()
  const asking = new Map<string, Promise<string | null>>()
  const now = deps.now ?? Date.now

  const ask = async (key: string, botId: string, chat: string) => {
    const number = await deps.numbers.get(botId)

    if (number?.state !== 'connected') return kept.get(key)?.image ?? null
    const image = pictureOf(await deps.fetch(number, chat))

    kept.delete(key)
    kept.set(key, { image, at: now() })
    if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value!)

    return image
  }

  /** Undefined when the contact is not one the owner can see. */
  return async (botId: string, contactId: string): Promise<string | null | undefined> => {
    const chat = await deps.chatOf(botId, contactId)

    if (!chat) return undefined
    const key = `${botId}\n${contactId}`
    const hit = kept.get(key)

    if (hit && now() - hit.at < PICTURE_TTL_MS) return hit.image
    let pending = asking.get(key)

    if (!pending) {
      pending = ask(key, botId, chat)
        .catch(() => hit?.image ?? null)
        .finally(() => asking.delete(key))
      asking.set(key, pending)
    }

    return pending
  }
}

export type ContactPictures = ReturnType<typeof contactPictures>
