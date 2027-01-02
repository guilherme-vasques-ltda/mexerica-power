// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isOwnMessage } from '../../components/agent/panel/conversationFollow.ts'

import type { Message } from '../../components/agent/panel/model.ts'

export type RequestEntry = {
  id: string
  number: number
  text: string
}

export function ownRequests(
  messages: readonly Message[],
  userId: string | undefined,
  foreign: boolean | undefined,
): RequestEntry[] {
  const rows: RequestEntry[] = []

  for (const message of messages) {
    const meta = message.metadata

    if (!isOwnMessage(message, userId, foreign) || message.turnKind || message.turnOrigin) continue
    if (meta && (meta.sender.type !== 'user' || meta.requestId || meta.channelPost)) continue
    const text = message.parts
      .flatMap((part) => (part.type === 'text' ? [part.text] : []))
      .join('\n')
    const hasAttachment = message.parts.some(
      (part) =>
        part.type === 'image' || part.type === 'local-file' || part.type === 'transfer-upload',
    )

    if (text.trim() || hasAttachment) rows.push({ id: message.id, number: rows.length + 1, text })
  }

  return rows
}

function normalized(value: string) {
  return value.toLocaleLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
}

export function matchRequest(row: RequestEntry, query: string, attachment: string) {
  return normalized(row.text.trim() ? row.text : attachment).includes(normalized(query.trim()))
}
