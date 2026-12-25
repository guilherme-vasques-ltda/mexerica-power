import type { Message } from '../../components/agent/panel/model.ts'

/**
 * The stored transcript, with each message already shown and unchanged as the same object: a
 * reply drawn once is not drawn again only because its turn ended and the transcript was reread.
 */
export function keepUnchanged(shown: readonly Message[], stored: Message[]): Message[] {
  const byId = new Map(shown.map((message) => [message.id, message]))

  return stored.map((message) => {
    const before = byId.get(message.id)

    // Both came through the same reader, so equal messages are written the same way.
    return before && JSON.stringify(before) === JSON.stringify(message) ? before : message
  })
}
