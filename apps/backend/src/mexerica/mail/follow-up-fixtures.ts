// Fictitious Gmail thread for both directions, no network.
import type { GmailMessage } from './gmail-message'

export const owner = 'me@example.org'
export const peer = 'ana@example.org'
export function letter(
  sent: boolean,
  answer = false,
  text = 'Proposta 42',
  from?: string,
): GmailMessage {
  return {
    id: answer ? 'b' : 'a',
    threadId: 'ab',
    internalDate: answer ? '200' : '100',
    labelIds: sent ? ['SENT'] : ['INBOX'],
    payload: {
      headers: [
        { name: 'From', value: from ?? (sent ? owner : peer) },
        { name: 'To', value: sent ? peer : owner },
        { name: 'Message-ID', value: answer ? '<b>' : '<a>' },
        { name: 'In-Reply-To', value: answer ? '<a>' : '' },
        { name: 'Subject', value: 'Proposta 42' },
      ],
      mimeType: 'text/plain',
      body: { data: Buffer.from(text).toString('base64url') },
    },
  }
}
