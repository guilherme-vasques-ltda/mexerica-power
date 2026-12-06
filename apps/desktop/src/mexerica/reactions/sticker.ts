// A bot's sticker: the `data-sticker` part the server puts on its reply, right after the
// mood's emoji in text. An app that knows the part draws the art in the emoji's place; any
// other app shows the emoji.
export const STICKER_MOODS = {
  comemorar: '🎉',
  combinado: '👍',
  pensando: '🤔',
  uau: '😮',
  acenar: '👋',
} as const

export type StickerMood = keyof typeof STICKER_MOODS

export type StickerPart = { type: 'data-sticker'; data: { art: string; mood: StickerMood } }

const ART = /^[a-z0-9-]{1,40}$/

const isMood = (value: unknown): value is StickerMood =>
  typeof value === 'string' && Object.hasOwn(STICKER_MOODS, value)

/** The part as stored, or null when it is not one this app can draw. */
export function readStickerPart(value: Record<string, unknown>): StickerPart | null {
  const data = value.data as { art?: unknown; mood?: unknown } | undefined

  return typeof data?.art === 'string' && ART.test(data.art) && isMood(data.mood)
    ? { type: 'data-sticker', data: { art: data.art, mood: data.mood } }
    : null
}

/** Where the Desktop keeps the sticker's image (copied from brand/assets/figurinhas). */
export function stickerUrl({ data }: StickerPart): string {
  return `/mexerica/figurinhas/${data.art}/${data.mood}.png`
}

/** Whether the part at `index` is the emoji a sticker right after it stands in for. */
export function isStickerEmoji(
  parts: readonly { type: string; text?: string; data?: unknown }[],
  index: number,
): boolean {
  const next = parts[index + 1]
  const mood = (next?.data as { mood?: unknown } | undefined)?.mood

  return (
    parts[index]?.type === 'text' &&
    next?.type === 'data-sticker' &&
    isMood(mood) &&
    parts[index]?.text === STICKER_MOODS[mood]
  )
}
