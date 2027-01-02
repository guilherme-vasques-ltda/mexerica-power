import { AppError } from '@/lib/errors'

import { SEND_TIMEOUT_MS } from './smtp'

import type { GmailRow } from './accounts'
import type { GmailConnection } from './gmail-connection'
import type { Sender } from './smtp'

export function createGmailSender({ request, readyToSend }: GmailConnection): Sender<GmailRow> {
  return {
    ready: readyToSend,

    async send(row, raw, _to, signal, reply, { beforeSend }) {
      const answer = await request(
        row,
        { signal, beforeSend },
        {
          method: 'POST',
          path: '/messages/send',
          body: {
            raw: raw.toString('base64url'),
            ...(reply?.threadId ? { threadId: reply.threadId } : {}),
          },
        },
        'send',
        SEND_TIMEOUT_MS,
      ).catch((error: unknown) => {
        if (beforeSend && error instanceof AppError && error.code === 'mail_draft_changed')
          throw error

        return error as Error
      })

      if (answer instanceof Error)
        return { state: 'code' in answer && isMailError(answer) ? 'refused' : 'uncertain' }
      const { status, refusal, data } = answer

      if (status !== null && status >= 200 && status < 300)
        return typeof (data as { id?: unknown } | null | undefined)?.id === 'string'
          ? { state: 'sent', rejected: [] }
          : { state: 'uncertain' }

      return { state: refusal >= 400 && refusal < 500 && refusal !== 408 ? 'refused' : 'uncertain' }
    },
  }
}

const isMailError = (error: Error & { code?: unknown }) =>
  typeof error.code === 'string' && error.code.startsWith('mail_')
