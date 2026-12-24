// The e-mail that tells a person the team answered. It carries no part of the conversation: the
// answer is read in the app. It goes out only after the answer is kept, one try at a time, and a
// failure stays on the message for the operator to see and send again.
import { createHash } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { escapeHtml, InvalidRecipientError, isEmailConfigured, sendEmail } from '@/lib/email'
import { users } from '@/lib/identity/shared'
import { logEvent } from '@/lib/observability'

import { BRAND_NAME } from '../brand'
import { fillTemplate, savedLanguage } from '../push-copy'

import copyByLanguage from './notice-copy.json'
import { supportMessages } from './store'
import { supportChatOn } from './switch'

import type { SupportedLanguage } from '../error-copy'
import type { EmailFailure, EmailState, SupportMessage } from './store'

type Copy = Record<'subject' | 'line' | 'how' | 'noReply', string>

const COPY = copyByLanguage as Record<SupportedLanguage, Copy>

/** Past this, a send that never reported back counts as failed and may be tried again. */
export const SENDING_TIMEOUT_MS = 2 * 60_000

export function buildNotice(language: SupportedLanguage) {
  const copy = COPY[language]
  const fill = (text: string) => fillTemplate(text, { brand: BRAND_NAME })
  const [subject, line, how, noReply] = [copy.subject, copy.line, copy.how, copy.noReply].map(fill)
  const dir = language === 'ur' ? 'rtl' : 'ltr'

  return {
    subject: subject!,
    text: `${line!}\n\n${how!}\n\n${noReply!}`,
    html: `<!DOCTYPE html>
<html lang="${language}" dir="${dir}">
<head><meta charset="utf-8"><meta name="color-scheme" content="light"></head>
<body style="margin:0;padding:32px 16px;background:#f6f6f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#1a1a1e">
  <div style="max-width:440px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px;border:1px solid #e6e6ea">
    <h1 style="margin:0 0 12px;font-size:18px;font-weight:600;line-height:1.35">${escapeHtml(subject!)}</h1>
    <p style="margin:0;font-size:14px;line-height:1.6;color:#33333a">${escapeHtml(line!)}</p>
    <p style="margin:12px 0 0;font-size:14px;line-height:1.6;color:#33333a">${escapeHtml(how!)}</p>
    <p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #e6e6ea;font-size:13px;line-height:1.6;color:#6b6b73">${escapeHtml(noReply!)}</p>
  </div>
</body>
</html>`,
  }
}

async function addressOf(userId: string): Promise<string | null> {
  if (!ObjectId.isValid(userId)) return null
  const user = await users().findOne(
    { _id: new ObjectId(userId), deletedAt: { $exists: false } },
    { projection: { email: 1 } },
  )

  return user?.email?.trim() || null
}

export type NoticeDeps = {
  configured?: typeof isEmailConfigured
  send?: typeof sendEmail
  address?: typeof addressOf
  language?: typeof savedLanguage
}

/** What the operator sees: a send that never reported back reads as failed. */
export function noticeView(email: EmailState, now: Date) {
  const stuck =
    (email.state === 'sending' || email.state === 'pending') &&
    now.getTime() - email.at.getTime() > SENDING_TIMEOUT_MS

  return {
    state: stuck ? ('failed' as const) : email.state,
    at: email.at.toISOString(),
    ...(stuck ? { reason: 'interrupted' as const } : email.reason ? { reason: email.reason } : {}),
  }
}

/**
 * One try to notify. False when the notice was already sent, another try is under way, or the
 * support chat is off: then it stays as it was, to be sent again once it is back on.
 */
export async function sendNotice(
  messageId: ObjectId,
  now: Date,
  deps: NoticeDeps = {},
): Promise<boolean> {
  if (!supportChatOn()) return false
  const message = await supportMessages().findOneAndUpdate(
    {
      _id: messageId,
      from: 'team',
      $or: [
        { 'email.state': { $in: ['pending', 'failed'] } },
        {
          'email.state': 'sending',
          'email.at': { $lt: new Date(now.getTime() - SENDING_TIMEOUT_MS) },
        },
      ],
    },
    {
      $set: { 'email.state': 'sending', 'email.at': now },
      $unset: { 'email.reason': '' },
      $inc: { 'email.attempts': 1 },
    },
    { returnDocument: 'after' },
  )

  if (!message?.email) return false
  const reason = await deliver(message, deps)

  // Only this try's own record: a later one, after this went quiet, keeps what it wrote.
  await supportMessages().updateOne(
    { _id: messageId, 'email.state': 'sending', 'email.attempts': message.email.attempts },
    {
      $set: reason
        ? { 'email.state': 'failed', 'email.reason': reason }
        : { 'email.state': 'sent' },
    },
  )
  logEvent(reason ? 'warn' : 'info', 'mexerica.support_chat.notice', {
    message_id: messageId.toHexString(),
    result: reason ?? 'sent',
  })

  return true
}

async function deliver(message: SupportMessage, deps: NoticeDeps): Promise<EmailFailure | null> {
  try {
    if (!(deps.configured ?? isEmailConfigured)()) return 'not_configured'
    const to = await (deps.address ?? addressOf)(message.userId)

    if (!to) return 'no_address'
    const language =
      message.email?.language ?? (await (deps.language ?? savedLanguage)(message.userId)) ?? 'en'

    await supportMessages().updateOne(
      { _id: message._id },
      { $set: { 'email.language': language } },
    )
    // The address is part of the key: after a change of address it is a different e-mail.
    const address = createHash('sha256').update(to.toLowerCase()).digest('hex').slice(0, 16)

    await (deps.send ?? sendEmail)({
      to,
      ...buildNotice(language),
      idempotencyKey: `support-reply/${message._id.toHexString()}/${address}`,
    })

    return null
  } catch (error) {
    return error instanceof InvalidRecipientError ? 'refused' : 'unavailable'
  }
}
