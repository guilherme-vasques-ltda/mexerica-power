import { catalogCardOf } from '../../src/mexerica/mcp-catalog-contract.ts'
import { accountSignal, stillCurrent } from '../account-request.ts'
import { agentAccount, AtlasHttpError } from '../agent/http.ts'

import type { CatalogCard, catalogDecision } from '../../src/mexerica/mcp-catalog-contract.ts'

export function catalogDevelopment(base: string) {
  const url = URL.parse(base)

  return (
    process.defaultApp &&
    process.platform === 'linux' &&
    process.env.NODE_ENV === 'development' &&
    Boolean(url && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  )
}

export async function catalogApproval(
  sessionId: string,
  teamId: string,
  decision?: ReturnType<typeof catalogDecision>,
): Promise<CatalogCard | undefined> {
  const account = await agentAccount()

  if (!catalogDevelopment(account.api)) return
  const scope = `/agent-sessions/${encodeURIComponent(sessionId)}/teams/${encodeURIComponent(teamId)}`
  const response = await fetch(`${account.api}${scope}/mcp-servers/catalog-approval`, {
    method: decision ? 'POST' : 'GET',
    headers: {
      authorization: `Bearer ${account.token}`,
      'x-mexerica-mcp-approval': '1',
      ...(decision ? { 'content-type': 'application/json' } : {}),
    },
    body: decision ? JSON.stringify(decision) : undefined,
    redirect: 'error',
    cache: 'no-store',
    signal: accountSignal(account, 5_000),
  })

  stillCurrent(account)
  if (!decision && [204, 400, 403, 404, 405].includes(response.status)) return
  if (!response.ok) throw new AtlasHttpError('MCP approval is not available', response.status)
  if (decision || response.status === 204) return
  const data = (await response.json()) as { card?: unknown }

  stillCurrent(account)

  return catalogCardOf(data.card)
}
