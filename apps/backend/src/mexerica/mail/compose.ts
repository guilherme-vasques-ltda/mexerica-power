// The exact bytes of a message, from the version of the draft the person confirmed.
import MailComposer from 'nodemailer/lib/mail-composer'

import type { AccountRow } from './accounts'
import type { MailPerson } from './contract'
import type { DraftContent } from './drafts'

const people = (list: MailPerson[]) => list.map(({ name, address }) => ({ name, address }))

/** Everyone the message goes to, each once. Bcc is only here: no recipient sees it. */
export const recipientsOf = ({ to, cc, bcc }: DraftContent): string[] => [
  ...new Map(
    [...to, ...cc, ...bcc].map(({ address }) => [address.toLowerCase(), address]),
  ).values(),
]

export function compose(
  account: AccountRow,
  { to, cc, bcc, subject, text, reply, files }: DraftContent,
  bytes: Buffer[],
): Promise<Buffer> {
  const references = [
    ...new Set([...(reply?.references ?? []), ...(reply?.messageId ? [reply.messageId] : [])]),
  ]

  // Gmail and Outlook read who gets a message from its headers, and take Bcc out before delivery.
  const keepBcc = account.provider !== 'imap'

  return new Promise((resolve, reject) => {
    const message = new MailComposer({
      from: { name: account.displayName, address: account.address },
      to: people(to),
      cc: people(cc),
      ...(keepBcc ? { bcc: people(bcc) } : {}),
      subject,
      text,
      ...(reply?.messageId ? { inReplyTo: reply.messageId } : {}),
      ...(references.length ? { references } : {}),
      attachments: files.map((file, index) => ({
        filename: file.name,
        contentType: file.type,
        contentDisposition: 'attachment',
        content: bytes[index],
      })),
      disableFileAccess: true,
      disableUrlAccess: true,
    }).compile()

    message.keepBcc = keepBcc
    message.build((error, raw) => {
      if (error) reject(error)
      else resolve(raw)
    })
  })
}
