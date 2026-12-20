// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentProviders, isBridgeId } from '../../../shared/mexerica/bot-bridge'
import { api } from '../../api'

import { bridgeCall } from './useExternalBots'

import type { AgentProviderId, AgentRemote } from '../../../shared/mexerica/bot-bridge'

/** Where each service hands out the key the person pastes: fixed pages, never from input. */
export const AGENT_KEY_PAGES: Record<AgentProviderId, string> = {
  capy: 'https://docs.capy.ai/api-reference/authentication',
  devin: 'https://docs.devin.ai/api-reference/overview',
}

export const serviceName = (provider: AgentProviderId) => agentProviders[provider].label

/**
 * Opens a private chat with one Captain (or with Devin): the server starts the conversation,
 * then the chat is created and tied to it. Returns the chat.
 */
export async function openAgentChat(
  teamId: string,
  provider: AgentProviderId,
  remote: AgentRemote,
) {
  const { id } = await bridgeCall<{ id: string }>(teamId, {
    kind: 'agent-open',
    provider,
    remote: remote.id,
    name: remote.name,
  })

  if (!isBridgeId(id)) throw new Error('Invalid conversation')
  try {
    const channel = (await api.agentCreateChannel(teamId, false, remote.name)).sessionId

    await bridgeCall(teamId, { kind: 'attach', id, channel, mode: 'direct' })

    return channel
  } catch (error) {
    await bridgeCall(teamId, { kind: 'revoke', id }).catch(() => null)
    throw error
  }
}

export function readRemotes(value: unknown): AgentRemote[] {
  if (!Array.isArray(value)) return []

  return value.flatMap((item: unknown) => {
    if (!item || typeof item !== 'object') return []
    const { id, name, description } = item as Record<string, unknown>

    if (typeof id !== 'string' || typeof name !== 'string' || !name.trim()) return []

    return [
      {
        id,
        name: name.trim(),
        ...(typeof description === 'string' && description.trim()
          ? { description: description.trim() }
          : {}),
      },
    ]
  })
}
