// Sending through the account's own server. A message is handed over once and never retried here.
import { Readable } from 'node:stream'

import SMTPConnection from 'nodemailer/lib/smtp-connection'

import { AppError } from '@/lib/errors'

import { passwordOf } from './accounts'
import { mailErrors } from './errors'
import { NETWORK_TIMEOUT_MS, dialPublic, openSocket } from './network'

import type { ImapRow } from './accounts'
import type { DraftContent, ReplySource } from './drafts'
import type { MailDial } from './network'
import type { MailRun } from './plugin'

type SmtpError = { code?: string; responseCode?: number }

/** A send takes less than this, whatever the server does. */
export const SEND_TIMEOUT_MS = 5 * 60_000

/**
 * `refused`: the server said no, or the message never started to go, so it did not go out.
 * `uncertain`: the connection was lost after the message started to go, so it may have.
 */
export type SmtpOutcome =
  { state: 'sent'; rejected: string[] } | { state: 'refused' } | { state: 'uncertain' }

export type Sender<Row> = {
  /** Checked before the draft is taken, so a failure here leaves it as it was. */
  ready: (row: Row, run: MailRun, raw: Buffer) => Promise<void>
  send: (
    row: Row,
    raw: Buffer,
    to: string[],
    signal: AbortSignal,
    reply: ReplySource | undefined,
    /** The same message before it was put together, for a provider that takes large files apart. */
    apart: {
      content: DraftContent
      bytes: Buffer[]
      guard: MailRun['guard']
      beforeSend?: MailRun['guard']
    },
  ) => Promise<SmtpOutcome>
}

export function createSmtp(dial: MailDial = dialPublic) {
  /** Signs in and runs `work`. The connection closes at the end, or as soon as `signal` aborts. */
  async function session<T>(
    row: ImapRow,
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
    async verify(row: ImapRow, signal: AbortSignal): Promise<void> {
      try {
        await session(row, signal, async () => {})
      } catch (error) {
        if (error instanceof AppError) throw error
        throw (error as SmtpError).code === 'EAUTH' ? mailErrors.signIn() : mailErrors.unreachable()
      }
    },

    async send(row: ImapRow, raw: Buffer, to: string[], signal: AbortSignal): Promise<SmtpOutcome> {
      let started = false
      // The client reads this only after the server accepted sender, recipients and DATA.
      const message = new Readable({
        read() {
          started = true
          this.push(raw)
          this.push(null)
        },
      })

      try {
        return await session(
          row,
          AbortSignal.any([signal, AbortSignal.timeout(SEND_TIMEOUT_MS)]),
          (client) =>
            new Promise<SmtpOutcome>((resolve, reject) => {
              client.send({ from: row.address, to, size: raw.length }, message, (error, info) => {
                if (error) reject(error)
                else resolve({ state: 'sent', rejected: info.rejected })
              })
            }),
        )
      } catch (error) {
        const answered = ((error as SmtpError).responseCode ?? 0) >= 400

        return { state: started && !answered ? 'uncertain' : 'refused' }
      }
    },
  }
}
