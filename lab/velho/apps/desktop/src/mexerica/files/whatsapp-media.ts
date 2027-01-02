// A bot's saved WhatsApp media as its files tell (MEP-253): where each came from, and the bulk
// removal from the bot's storage that the server takes 1 to 200 ids at a time.
export type WhatsappOrigin = { messageId?: string; contactId?: string; at?: string }

/** What `POST .../whatsapp/media/remove` answers: gone (or never there), failed, bytes freed. */
export type MediaRemoval = { removed: string[]; failed: string[]; freedBytes: number }

/** The most ids one removal takes; more are sent in turns. */
export const MEDIA_REMOVAL_MAX = 200

const isText = (value: unknown): value is string => typeof value === 'string'
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function parseWhatsappOrigin(raw: Record<string, unknown>): WhatsappOrigin {
  const { messageId, contactId, at } = raw

  return {
    ...(isText(messageId) ? { messageId } : {}),
    ...(isText(contactId) ? { contactId } : {}),
    ...(isText(at) ? { at } : {}),
  }
}

export function parseMediaRemoval(raw: unknown): MediaRemoval {
  const ids = (value: unknown) => (Array.isArray(value) ? value.filter(isText) : [])

  if (!isRecord(raw)) return { removed: [], failed: [], freedBytes: 0 }
  const freed = raw.freedBytes

  return {
    removed: ids(raw.removed),
    failed: ids(raw.failed),
    freedBytes: typeof freed === 'number' && Number.isFinite(freed) && freed >= 0 ? freed : 0,
  }
}

/** The ids of one removal: 1 to MEDIA_REMOVAL_MAX of them, or it is refused. */
export function removalIds(fileIds: readonly unknown[]): readonly unknown[] {
  if (!Array.isArray(fileIds) || !fileIds.length || fileIds.length > MEDIA_REMOVAL_MAX)
    throw new Error('Invalid media removal')

  return fileIds
}
