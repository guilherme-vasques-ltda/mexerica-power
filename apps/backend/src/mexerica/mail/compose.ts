// The exact bytes of a message, from the version of the draft the person confirmed.
import MailComposer from 'nodemailer/lib/mail-composer'

import type { AccountRow } from './accounts'
import type { MailPerson } from './contract'
import type { DraftContent } from './drafts'

const people = (list: MailPerson[]) => list.map(({ name, address }) => ({ name, address }))

/** Everyone the message goes to, each once. Bcc is only here: it is never written in the message. */
export const recipientsOf = ({ to, cc, bcc }: DraftContent): string[] => [
  ...new Map(
    [...to, ...cc, ...bcc].map(({ address }) => [address.toLowerCase(), address]),
  ).values(),
]

export function compose(
  account: AccountRow,
  { to, cc, subject, text, reply, files }: DraftContent,
  bytes: Buffer[],
): Promise<Buffer> {
  const references = [
    ...new Set([...(reply?.references ?? []), ...(reply?.messageId ? [reply.messageId] : [])]),
  ]

  return new Promise((resolve, reject) => {
    new MailComposer({
      from: { name: account.displayName, address: account.address },
      to: people(to),
      cc: people(cc),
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
    })
      .compile()
      .build((error, message) => {
        if (error) reject(error)
        else resolve(message)
      })
  })
}
