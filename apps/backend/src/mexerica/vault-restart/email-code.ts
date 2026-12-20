// The code mailed to the account when a provider's answer alone is not enough (MEP-539, RC2).
import { randomInt } from 'node:crypto'

import { AppError } from '@/lib/errors'

import { account, challenges, emailCodeHash, open, remaining, requireRestart } from './challenge'

export type Mailer = {
  available: () => boolean
  send: (to: string, message: { subject: string; text: string; html: string }) => Promise<void>
}

/** Mails the one code this challenge allows, when the provider's answer alone was not enough. */
export async function mailChallengeCode(
  userId: string,
  sessionId: string | undefined,
  challengeId: string,
  mailer: Mailer,
) {
  requireRestart(sessionId)
  const doc = await open(userId, sessionId, challengeId)

  if (!remaining(doc).includes('email_code') || doc.emailCodeHash)
    throw new AppError(409, 'vault_restart_code_sent', 'No code to send for this step')
  if (!mailer.available())
    throw new AppError(
      503,
      'vault_restart_email_unavailable',
      'This server cannot send the code; contact support',
    )
  const code = randomInt(0, 1_000_000).toString().padStart(6, '0')
  const set = await challenges().updateOne(
    { _id: doc._id, emailCodeHash: { $exists: false } },
    { $set: { emailCodeHash: emailCodeHash(doc._id, code) } },
  )

  if (set.modifiedCount !== 1)
    throw new AppError(409, 'vault_restart_code_sent', 'No code to send for this step')
  const { email } = await account(userId)
  const line = `Your code to start your Vault again: ${code}. It is only for this, and only for the next few minutes.`
  const warn =
    'If you did not ask for this, do not share the code: change your password and end your other sessions.'

  await mailer.send(email, {
    subject: 'Code to start your Vault again',
    text: `${line}\n\n${warn}`,
    html: `<p>${line}</p><p>${warn}</p>`,
  })

  return { sent: true }
}
