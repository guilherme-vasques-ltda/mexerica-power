import { ID, record } from '../whatsapp/contract.ts'

import type { WhatsappRequest } from '../whatsapp/client.ts'
import type { StatusRule } from './contract.ts'

const rulesPath = (teamId: string, botId: string) => {
  if (!ID.test(teamId) || !ID.test(botId)) throw new Error('Invalid bot')

  return `/mexerica-plugins/${teamId}/plan-status/${botId}`
}

/** The plans this Bot may read for a while; none on a server that does not keep them. */
export async function readStatusRules(
  request: WhatsappRequest,
  teamId: string,
  botId: string,
): Promise<StatusRule[]> {
  try {
    const { rules } = record(await request('GET', rulesPath(teamId, botId)))

    if (!Array.isArray(rules)) return []

    return rules.flatMap((rule: unknown) => {
      const { id, planRef, expiresAt } = record(rule)

      return typeof id === 'string' && typeof planRef === 'string' && Number.isFinite(expiresAt)
        ? [{ id, planRef, expiresAt: expiresAt as number }]
        : []
    })
  } catch (error) {
    if ((error as { status?: unknown } | null)?.status === 404) return []
    throw error
  }
}

export async function revokeStatusRule(
  request: WhatsappRequest,
  teamId: string,
  botId: string,
  id: string,
) {
  if (!ID.test(id)) throw new Error('Invalid authorization')

  return record(await request('DELETE', `${rulesPath(teamId, botId)}/${id}`)).revoked === true
}
