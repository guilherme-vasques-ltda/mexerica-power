// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The three ways to write from a message: to its sender, to everyone in it, or on to someone else.
import { t } from '../../i18n'

import { longDate, subjectText } from './format'
import { formatRecipients, forwardDraft, replyAllTo, replyDraft } from './model'

import type { MailAccount, Message } from '../../../shared/mexerica/mail-contract'
import type { ComposerStart } from './use-draft'

export type Answers = {
  hasOthers: (message: Message) => boolean
  reply: (message: Message) => void
  replyAll: (message: Message) => void
  /** Missing when the server cannot take the files along. */
  forward?: (message: Message) => void
}

/** Never Bcc: the server does not say who was in it. */
const heading = (message: Message) =>
  [
    `---------- ${t('Forwarded message')} ----------`,
    t('From: {people}', { people: formatRecipients(message.from) }),
    t('Date: {date}', { date: longDate(message.date) }),
    t('Subject: {subject}|email', { subject: subjectText(message.subject) }),
    t('To: {people}', { people: formatRecipients(message.to) }),
    ...(message.cc.length ? [t('Cc: {people}', { people: formatRecipients(message.cc) })] : []),
  ].join('\n')

export function answersFor(
  accounts: MailAccount[],
  canForward: boolean,
  compose: (start: ComposerStart) => void,
): Answers {
  const own = accounts.map((account) => account.address)
  const replyTo = (message: Message) =>
    replyDraft(
      message,
      t('On {date}, {name} wrote:', {
        date: longDate(message.date),
        name: message.from[0]?.name || message.from[0]?.address || t('Unknown sender'),
      }),
      accounts.find((account) => account.id === message.accountId)?.address,
    )

  return {
    hasOthers: (message) => {
      const { to, cc } = replyAllTo(message, own)

      return to.length + cc.length > 1
    },
    reply: (message) => compose({ accountId: message.accountId, prefill: replyTo(message) }),
    replyAll: (message) => {
      const { to, cc, hiddenCopy } = replyAllTo(message, own)

      compose({
        accountId: message.accountId,
        prefill: { ...replyTo(message), to, cc },
        ...(hiddenCopy
          ? {
              note: t(
                'You may have received this email as a hidden copy (Bcc). If you send this, everyone in To and Cc will know.',
              ),
            }
          : {}),
      })
    },
    ...(canForward
      ? {
          forward: (message: Message) =>
            compose({
              accountId: message.accountId,
              prefill: forwardDraft(message, heading(message)),
              ...(message.truncated
                ? { note: t('This email is very long, so its end was not copied here.') }
                : {}),
            }),
        }
      : {}),
  }
}
