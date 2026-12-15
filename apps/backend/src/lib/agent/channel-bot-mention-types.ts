// A person's post can name a channel's Bot two ways (MEP-792): to wake it, or only to cite it as
// context. Each chip the Desktop sends is one occurrence, placed by its UTF-16 range in the text.
// Pure: the message metadata parser and the channel router both read it.

export type BotMentionMode = 'wake' | 'reference'

/** One `@Name` chip of a channel's Bot, as the server checked it against the posted text. */
export type ChannelBotMention = {
  id: string
  /** The Bot's title when posted: the text at `start`..`end` is `@` and this. */
  displayName: string
  /** UTF-16 offsets into the post's text, `@` included; `end` is exclusive. */
  start: number
  end: number
  mode: BotMentionMode
}

/** More occurrences than any real post has; the request is refused, never cut short. */
export const MAX_BOT_MENTIONS = 100

export const BOT_MENTION_MODES: readonly BotMentionMode[] = ['wake', 'reference']

const isMode = (value: unknown): value is BotMentionMode =>
  BOT_MENTION_MODES.includes(value as BotMentionMode)

const isOffset = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

/**
 * Stored occurrences, as the server wrote them. A malformed record is dropped rather than
 * failing the transcript, and an absent mode is a wake, as a chip without one always was.
 */
export function parseBotMentions(value: unknown): ChannelBotMention[] | undefined {
  if (!Array.isArray(value)) return undefined
  const mentions = value.flatMap((item: Partial<ChannelBotMention> | null) =>
    item &&
    typeof item.id === 'string' &&
    item.id &&
    typeof item.displayName === 'string' &&
    isOffset(item.start) &&
    isOffset(item.end) &&
    item.start < item.end &&
    (item.mode === undefined || isMode(item.mode))
      ? [
          {
            id: item.id,
            displayName: item.displayName,
            start: item.start,
            end: item.end,
            mode: item.mode ?? 'wake',
          },
        ]
      : [],
  )

  return mentions.length > 0 ? mentions : undefined
}

/** The Bots a structured post decided for: `[]` is a post that wakes none. */
export function parseWakeAgentIds(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined

  return value.filter((id): id is string => typeof id === 'string' && id !== '')
}

/**
 * Who the occurrences wake, once each: a Bot woken anywhere in the post is woken, whatever
 * order its occurrences come in; one only ever cited is left out.
 */
export function botMentionIntent(mentions: readonly Pick<ChannelBotMention, 'id' | 'mode'>[]) {
  const wake = new Set<string>()
  const referenceOnly = new Set<string>()

  for (const { id, mode } of mentions) (mode === 'reference' ? referenceOnly : wake).add(id)
  for (const id of wake) referenceOnly.delete(id)

  return { wake, referenceOnly }
}

/**
 * The text with each occurrence blanked out, for the legacy `@Name` matcher: what a chip already
 * says must not be found again there. Blanks keep every other offset and word boundary.
 */
export function maskBotMentions(
  text: string,
  mentions: readonly Pick<ChannelBotMention, 'start' | 'end'>[],
): string {
  if (mentions.length === 0) return text
  const chars = text.split('')

  for (const { start, end } of mentions)
    for (let i = start; i < end && i < chars.length; i++) chars[i] = ' '

  return chars.join('')
}
