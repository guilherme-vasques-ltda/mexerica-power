// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n/index.ts'

import type { StatusDotTone } from '../../components/ui/status-dot'
import { isAgentProvider } from '../../../shared/mexerica/bot-bridge.ts'

import type { AgentProviderId, BridgeLink } from '../../../shared/mexerica/bot-bridge'

export const agentService = (link: Pick<BridgeLink, 'providerId'>) =>
  link.providerId === 'devin' ? 'Devin' : 'Capy'

/** Where a chat with a Capy Captain or with Devin stands, in the words the person sees. */
export function agentStateText(link: BridgeLink, channel: string) {
  const service = agentService(link)
  const grant = link.conversations.find((item) => item.channel === channel)

  if (link.agent?.failed === 'unauthorized')
    return t('{service} did not accept the key. Paste a new key.', { service })
  if (link.agent?.failed)
    return t('{service} refused the last message. Start a new chat.', { service })
  if (link.agent?.stopped)
    return link.providerId === 'devin'
      ? t(
          'Devin stopped with an error. Open the session in Devin to see why, then start a new chat.',
        )
      : t('The Captain stopped with an error in Capy. Change its model in Capy, then write again.')
  if (grant?.waiting) return t('Sending to {service}…', { service })
  if (link.agent?.reading) return t('{name} answers here', { name: link.name })

  return t('Connected to {service}', { service })
}

export function agentStateTone(link: BridgeLink): StatusDotTone {
  return link.agent?.failed || link.agent?.stopped ? 'warning' : 'running'
}

export const agentHint = (link: BridgeLink) =>
  t('What you write goes to {name} in {service}, and the answer comes back here.', {
    name: link.name,
    service: agentService(link),
  })

/** The page's name: the connection with Grok, Capy or Devin. */
export const connectionTitle = (link?: BridgeLink) =>
  link && isAgentProvider(link.providerId)
    ? t('Connection with {service}', { service: agentService(link) })
    : link?.providerId === 'muse' || link?.providerId === 'dots'
      ? t('Connection with {service}', { service: link.provider })
      : t('Connection with Grok')

export const agentProviderOf = (link: Pick<BridgeLink, 'providerId'>): AgentProviderId =>
  link.providerId === 'devin' ? 'devin' : 'capy'
