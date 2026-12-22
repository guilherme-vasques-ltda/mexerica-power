// Signing in to the account's own sending server.
import SMTPConnection from 'nodemailer/lib/smtp-connection'

import { AppError } from '@/lib/errors'

import { passwordOf } from './accounts'
import { mailErrors } from './errors'
import { NETWORK_TIMEOUT_MS, dialPublic, openSocket } from './network'

import type { AccountRow } from './accounts'
import type { MailDial } from './network'

type SmtpError = { code?: string }

export function createSmtp(dial: MailDial = dialPublic) {
  /** Signs in and runs `work`. The connection closes at the end, or as soon as `signal` aborts. */
  async function session<T>(
    row: AccountRow,
    signal: AbortSignal,
    work: (client: SMTPConnection) => Promise<T>,
  ): Promise<T> {
    const target = await dial(row.smtp)
    const client = new SMTPConnection({
      connection: await openSocket(target, signal),
      host: target.address,
      // What the server is told about this one: never its own name.
      name: '[127.0.0.1]',
      port: target.port,
      secure: target.secure,
      requireTLS: !target.secure,
      tls: { ...target.tls, minVersion: 'TLSv1.2' },
      greetingTimeout: NETWORK_TIMEOUT_MS,
      socketTimeout: 2 * NETWORK_TIMEOUT_MS,
    })

    try {
      return await new Promise<T>((resolve, reject) => {
        const lost = () => {
          reject(mailErrors.unreachable())
        }

        client.on('error', reject)
        client.once('end', lost)
        client.connect((failed) => {
          if (failed) {
            reject(failed)

            return
          }
          client.login({ user: row.username, pass: passwordOf(row) }, (denied) => {
            if (denied) reject(denied)
            else work(client).then(resolve, reject)
          })
        })
      })
    } finally {
      client.close()
    }
  }

  return {
    async verify(row: AccountRow, signal: AbortSignal): Promise<void> {
      try {
        await session(row, signal, async () => {})
      } catch (error) {
        if (error instanceof AppError) throw error
        throw (error as SmtpError).code === 'EAUTH' ? mailErrors.signIn() : mailErrors.unreachable()
      }
    },
  }
}

export type Smtp = ReturnType<typeof createSmtp>
