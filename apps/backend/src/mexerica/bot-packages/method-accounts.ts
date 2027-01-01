import { config } from '@/config'
import { isMicrosoftProvider } from '@/lib/personal-credentials/microsoft'

import { packGateAtCall } from '../bot-packs/call-guard'
import { catalogConnectionsForAgent } from '../composio-catalog-prompt'
import { officialConversationAccounts } from '../official-mcp/conversation-accounts'

import { selectedPackageCredentials } from './selected-credentials'

import type { PackSource } from '../bot-packs/context'
import type { MethodAccount } from './required-method'

/** Reads the Agent's selected accounts and the existing access gates, without making provider calls. */
export async function methodAccounts(source: PackSource): Promise<MethodAccount[]> {
  const { sessionId, teamId, userId } = source
  const [plugins, connectors, { credentials, microsoft }, allowed] = await Promise.all([
    catalogConnectionsForAgent({ sessionId, userId }, teamId),
    officialConversationAccounts({ teamId, userId, conversationId: sessionId, activeOnly: true }),
    selectedPackageCredentials(source),
    packGateAtCall(sessionId, teamId, undefined),
  ])
  const found: MethodAccount[] = microsoft

  for (const { id, name, service } of plugins)
    if (allowed('plugin', id)) found.push({ provider: service, id, labels: [name] })
  for (const { id, providerId, label } of connectors)
    if (allowed('connector', id)) found.push({ provider: providerId, id, labels: [label] })

  for (const entry of credentials) {
    if (entry.provider === 'personal' && isMicrosoftProvider(entry.id)) continue
    const gmail = /^personal-credentials\/gmail\/token\?connectionId=(.+)$/u.exec(
      entry.credentialPath ?? '',
    )
    const id = gmail?.[1] ?? entry.id
    const provider = gmail ? 'gmail' : entry.provider === 'personal' ? entry.id : entry.provider

    // Catalog entries may also be listed as credentials. Their access was checked above.
    if (entry.provider === 'composio-catalog') continue
    const login = gmail && /\(([^()]+)\)$/u.exec(entry.label)?.[1]

    if (provider !== 'gmail' || gmail || !config.byos.mexericaComposioCatalog)
      found.push({ provider, id, labels: login ? [entry.label, login] : [entry.label] })
  }

  return found
}
