import type { UIMessage } from 'ai'

/**
 * The id a run's reply is stored under: its stream's, which every client that
 * streamed the turn already knows. A client gives its live reply the same id, so
 * the stored transcript replaces it as the same message and nothing drawn in it
 * is thrown away. A turn handed on to another run stores one reply per run.
 *
 * The iPhone and Android apps name the stream after the message it answers (MEP-725). One id
 * stores one message, so that reply takes an id of its own, the same on every try.
 */
export function replyMessageId(streamId: string, turn: Pick<UIMessage, 'id' | 'role'>[]): string {
  const taken = turn.some(({ id, role }) => role === 'user' && id === streamId)

  return taken ? `${streamId}-reply` : streamId
}
