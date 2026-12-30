import { agentConversations } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { teamCredentialFor } from '@/lib/personal-credentials'

import { enforcePersonalConnectionPolicy } from './connection-policy-store'
import { ownerClaims } from './personal-owner-access'

import type { MicrosoftProvider } from '@/lib/personal-credentials/microsoft'

/** The schema lookup can outlive a permission, a connection or the conversation token. */
export function microsoftDispatch(
  authorization: string,
  provider: MicrosoftProvider,
  claims: Awaited<ReturnType<typeof ownerClaims>>,
  connectionId: string,
  remote: string,
) {
  return {
    check: async () => {
      if (!claims.hum && !claims.connectionId)
        throw new AppError(
          409,
          'personal_credential_account_required',
          'An automation must name the Microsoft account with connectionId',
        )
      const current = await ownerClaims(authorization, provider, claims.connectionId)
      const account = await teamCredentialFor(
        current.own,
        provider,
        current.tid,
        current.connectionId,
        true,
      )

      if (
        !account ||
        account._id.toHexString() !== connectionId ||
        account.composioAccountId !== remote ||
        account.reconnectRequiredAt ||
        current.botId !== claims.botId
      )
        throw new AppError(
          404,
          'personal_credential_account_not_found',
          'Choose the Microsoft account again',
        )
      await enforcePersonalConnectionPolicy(current, account)
    },
    async succeeded() {
      // Only the last successful call per service. Do not invite a retry of an external write
      // just because recording its result failed.
      try {
        await agentConversations().updateOne(
          { sessionId: claims.sid, teamId: claims.tid, userId: claims.own },
          { $set: { [`mexericaMicrosoftUse.${provider}`]: { connectionId, at: new Date() } } },
        )
      } catch {
        logEvent('warn', 'microsoft.usage.failed', { provider })
      }
    },
  }
}
