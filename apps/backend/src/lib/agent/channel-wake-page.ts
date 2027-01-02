import { readChannelMessages } from './db/channels'

/** The chats in one turn split half the 1 MiB a prompt may take evenly; the rest is the turn's. */
export const POSTS_BYTES = 512 * 1024
const POST_CHARS = 20_000

/** What words take in a prompt's frame: posts are JSON inside its JSON, so quotes are escaped twice. */
const promptBytes = (words: string) => Buffer.byteLength(JSON.stringify(JSON.stringify(words)))

/**
 * A post's words as a notice carries them. The runtime refuses a prompt over 1 MiB, and a refused
 * wake leaves its posts unread, so one long post, or many that together pass `room` bytes, would
 * fail every later wake too: the agent reads them with channel_read instead.
 */
export function inlinePost(words: string, index: number, room = Infinity): string {
  const pointer = `Too long to show here: call channel_read with before ${String(index + 1)} and limit 1 to read it whole.`
  // Words no longer than the pointer to them are always shown.
  const fits = promptBytes(words) <= Math.max(room, promptBytes(pointer))

  return words.length <= POST_CHARS && fits ? words : pointer
}

export function channelPage(
  page: Awaited<ReturnType<typeof readChannelMessages>>,
  room: number,
): string {
  let left = room
  const inline = (words: string, index: number) => {
    const shown = inlinePost(words, index, left)

    left -= promptBytes(shown)

    return shown
  }
  const files = page.messages.some((message) => message.uploads)
  // Newest first, so when they do not all fit, the post the agent is asked to answer does.
  const messages = page.messages.toReversed().map(({ uploads, ...message }) => ({
    ...message,
    text: inline(message.text, message.index),
    ...(message.replyTo ? { replyTo: inline(message.replyTo, message.index) } : {}),
    ...(uploads
      ? {
          files: uploads.length,
          getFiles: { tool: 'channel_read', before: message.index + 1, limit: 1 },
        }
      : {}),
  }))

  return JSON.stringify(
    {
      ...page,
      messages: messages.toReversed(),
      note:
        [
          page.note,
          files &&
            'The files of these posts are not on this runtime yet: before answering, call channel_read with the getFiles arguments of each post that has files. A call without them returns only newer posts, never these files.',
          page.more && 'More was posted: call channel_read for the rest.',
        ]
          .filter(Boolean)
          .join(' ') || undefined,
    },
    null,
    2,
  )
}

/** A wake carries the new requests from its unread page alongside the rendered posts. */
export async function readWakePage(
  channel: Parameters<typeof readChannelMessages>[0],
  sessionId: string,
  ownerId: string,
) {
  const startsQuestionChain: string[] = []
  const page = await readChannelMessages(
    channel,
    sessionId,
    ownerId,
    true,
    undefined,
    false,
    (ids) => {
      startsQuestionChain.push(...ids)
    },
  )

  return { page, startsQuestionChain }
}
