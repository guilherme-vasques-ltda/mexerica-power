// Where a received audio or video went in the bot's own storage (MEP-180 S7), kept on its message.

export const STORED_STATES = ['saving', 'saved', 'not_saved', 'removed'] as const
export type StoredState = (typeof STORED_STATES)[number]

/** What the app sees: the file in the bot's `whatsapp/` folder, once it is there. */
export type StoredMediaView = {
  state: StoredState
  fileId?: string
  name?: string
  size?: number
  contentType?: string
}

/** Stored beside the message; `since` is when saving began. */
export type StoredMediaField = StoredMediaView & { since?: Date }

/** A save that has not ended after this long ended without a word: it reads as not saved. */
export const SAVING_MS = 15 * 60_000

export function storedView(field: StoredMediaField, now = new Date()): StoredMediaView {
  if (field.state === 'saving') {
    const stuck = !field.since || now.getTime() - field.since.getTime() > SAVING_MS

    return { state: stuck ? 'not_saved' : 'saving' }
  }
  if (field.state !== 'saved') return { state: field.state }

  return {
    state: 'saved',
    ...(field.fileId ? { fileId: field.fileId } : {}),
    ...(field.name ? { name: field.name } : {}),
    ...(field.size !== undefined ? { size: field.size } : {}),
    ...(field.contentType ? { contentType: field.contentType } : {}),
  }
}
