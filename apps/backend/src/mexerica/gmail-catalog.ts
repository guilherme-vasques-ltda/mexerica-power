import { credentialSourceOf } from '@/lib/agent/db/credential-source'
import { isBot } from '@/lib/agent/db/read-state'

import { gmailAccountSummaries, legacyGmailAccount } from './gmail-accounts'
import { gmailGenericEnabled, migrateGmailBot, openGmailAccounts } from './gmail-generic'
import {
  GMAIL_ACTIVE_HINT,
  GMAIL_GENERIC_HINT,
  gmailAccountId,
  legacyGmailId,
} from './gmail-policy'

import type { AgentRef } from '@/lib/agents/identity'

export async function catalogGmailAccess(agent: AgentRef, teamId: string) {
  const source = await credentialSourceOf(agent.sessionId)

  if (
    !source ||
    source.archivedAt ||
    source.teamId !== teamId ||
    source.userId !== agent.userId ||
    agent.credentialLimit
  ) {
    return { account: undefined, hint: GMAIL_ACTIVE_HINT }
  }
  const grant = source.mexericaGmailGrant
  const legacy = grant ? undefined : await legacyGmailAccount(agent.userId, teamId)

  if (!grant && !legacy) return
  const providers = source.credentialAccess?.personalCredentialIds
  const id = gmailAccountId(
    grant,
    !providers || providers.includes('gmail'),
    legacyGmailId(legacy, isBot(source) ? source.createdAt : undefined),
  )

  if (gmailGenericEnabled()) {
    const bot = { teamId, botId: source.sessionId, userId: agent.userId }

    await migrateGmailBot(bot, id)
    const open = new Set(await openGmailAccounts(bot))
    const single = open.size === 1 ? [...open][0] : undefined
    const enabled = (await gmailAccountSummaries(agent.userId, teamId)).filter((entry) =>
      open.has(entry.id),
    )

    return {
      account: enabled.find((entry) => entry.id === single),
      accounts: enabled,
      hint: `${GMAIL_GENERIC_HINT} Use the google-workspace skill with one of these connectionIds: ${
        enabled.map((entry) => `${entry.displayName} = ${entry.id}`).join('; ') || 'none'
      }.`,
    }
  }
  const account = id
    ? (await gmailAccountSummaries(agent.userId, teamId)).find((entry) => entry.id === id)
    : undefined

  return {
    account,
    hint: `${GMAIL_ACTIVE_HINT} Use the google-workspace skill and connectionId ${id ?? ''}.`,
  }
}
