// Outlook and Microsoft 365, through the connection the person made in Mexerica Plugins.
import { config } from '@/config'
import { microsoftEmail } from '@/lib/personal-credentials/microsoft'

import { mailErrors } from './errors'
import { createPluginConnection } from './plugin-connection'

import type { PluginRow } from './accounts'
import type { MailRun } from './plugin'
import type { PluginOperation, PluginPost, PluginRequest } from './plugin-connection'

/** Without it the name of a message changes each time it goes to another folder. */
export const SAME_NAME = { Prefer: 'IdType="ImmutableId"' }

export const outlookOffered = () => config.mexericaMail.outlook && !!config.byos.composio.apiKey

export function createOutlookConnection(post?: PluginPost) {
  const { ask, request } = createPluginConnection(
    {
      provider: 'outlook',
      api: 'https://graph.microsoft.com/v1.0',
      allow: async () => {
        if (!config.mexericaMail.outlook) throw mailErrors.outlookOff()
      },
      reconnect: mailErrors.outlookReconnect,
      unreachable: mailErrors.outlookUnreachable,
    },
    post,
  )
  const named = (what: PluginRequest) => ({ ...what, headers: { ...SAME_NAME, ...what.headers } })

  /** The address Outlook itself gives has to be the one the person sees here. */
  async function verify(row: PluginRow, run: Pick<MailRun, 'signal'>) {
    const query = { $select: 'mail,userPrincipalName' }
    const address = microsoftEmail(await ask(row, run, { method: 'GET', path: '/me', query }))

    if (typeof address !== 'string' || address.toLowerCase() !== row.address)
      throw mailErrors.outlookReconnect()
  }

  return {
    ask: (row: PluginRow, run: Pick<MailRun, 'signal'>, what: PluginRequest) =>
      ask(row, run, named(what)),
    request: (
      row: PluginRow,
      run: Pick<MailRun, 'signal'>,
      what: PluginRequest,
      operation?: PluginOperation,
      timeoutMs?: number,
    ) => request(row, run, named(what), operation, timeoutMs),
    verify,
  }
}

export type OutlookConnection = ReturnType<typeof createOutlookConnection>
