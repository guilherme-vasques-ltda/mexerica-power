// Gmail, through the connection the person made in Mexerica Plugins.
import { config } from '@/config'

import { gmailSuspended } from '../gmail-suspension'

import { mailErrors } from './errors'
import { createPluginConnection } from './plugin-connection'

import type { PluginRow } from './accounts'
import type { MailRun } from './plugin'
import type { PluginPost } from './plugin-connection'

export const gmailOffered = () => !!config.byos.composio.apiKey

export function createGmailConnection(post?: PluginPost) {
  const connection = createPluginConnection(
    {
      provider: 'gmail',
      api: 'https://gmail.googleapis.com/gmail/v1/users/me',
      allow: async (asker, operation) => {
        if (await gmailSuspended(asker, operation)) throw mailErrors.gmailOff()
      },
      reconnect: mailErrors.gmailReconnect,
      unreachable: mailErrors.gmailUnreachable,
    },
    post,
  )

  /** The address Gmail itself gives has to be the one the person sees here. */
  async function verify(row: PluginRow, run: Pick<MailRun, 'signal'>) {
    const { emailAddress } = await connection.ask(row, run, { method: 'GET', path: '/profile' })

    if (typeof emailAddress !== 'string' || emailAddress.toLowerCase() !== row.address)
      throw mailErrors.gmailReconnect()
  }

  return { ...connection, verify }
}

export type GmailConnection = ReturnType<typeof createGmailConnection>
