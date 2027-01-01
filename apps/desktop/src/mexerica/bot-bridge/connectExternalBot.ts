// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { bridgeProviders, isBridgeId } from '../../../shared/mexerica/bot-bridge'
import { api } from '../../api'

import { nextBotName } from './connectionState'
import { keepFreshCredential } from './freshCredential'
import { bridgeCall } from './useExternalBots'

import type { BridgeLink, BridgeProviderId } from '../../../shared/mexerica/bot-bridge'

/**
 * Creates the link and its private chat in one go, with no form: the chat opens on the
 * connection page, which shows the steps in Grok. Returns the chat.
 */
export async function connectExternalBot(
  teamId: string,
  links: readonly BridgeLink[],
  provider: BridgeProviderId = 'grok',
) {
  const name = nextBotName(
    links.map((link) => link.name),
    provider === 'grok' ? 'Grok' : bridgeProviders[provider].label,
  )
  const offer = await bridgeCall<{ id: string; code: string }>(teamId, {
    kind: 'invite',
    name,
    account: name,
    // Older servers know only Grok: they get the request they always got.
    ...(provider === 'grok' ? {} : { provider }),
  })

  if (!isBridgeId(offer.id)) throw new Error('Invalid invitation')
  const { credential } = await bridgeCall<{ credential: string }>(teamId, {
    kind: 'enroll',
    id: offer.id,
    code: offer.code,
  })

  if (!/^[\w-]{43}$/u.test(credential)) throw new Error('Invalid credential')
  try {
    const channel = (await api.agentCreateChannel(teamId, false, name)).sessionId

    await bridgeCall(teamId, { kind: 'attach', id: offer.id, channel, mode: 'direct' })
    keepFreshCredential(channel, offer.id, credential)

    return channel
  } catch (error) {
    // A link with no chat could never be reached: drop it so no unused credential stays alive.
    await bridgeCall(teamId, { kind: 'revoke', id: offer.id }).catch(() => null)
    throw error
  }
}
