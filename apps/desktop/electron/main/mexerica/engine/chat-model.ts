// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { publishedProfile } from '../../../../shared/mexerica/model-profile/index.ts'
import { connectAiProviderFor } from '../provider-key-proof.ts'

import { engineProtocol } from './policy.ts'

import type { Binding, Connection, Sources } from './bindings.ts'

export const CHAT_MODEL_INCOMPATIBLE = 'This model does not support chat. Choose another model.'

export class ChatModelIncompatible extends Error {
  constructor() {
    super(CHAT_MODEL_INCOMPATIBLE)
  }
}

const chatModelGuardEnabled = () => process.env.MEXERICA_ENGINE_CHAT_MODEL_GUARD !== '0'
const noChatModelVeto = () => false

const channels = {
  'anthropic-messages': 'messages',
  'openai-chat': 'chat-completions',
  'openai-responses': 'responses',
} as const

export function chatModelVeto(connection?: Pick<Connection, 'baseUrl' | 'protocol'>) {
  if (!chatModelGuardEnabled() || !connection) return noChatModelVeto
  const provider = connectAiProviderFor(connection.baseUrl)

  if (provider?.protocol !== connection.protocol) return noChatModelVeto
  const channel = channels[engineProtocol(connection, false)]

  return (model: string) =>
    publishedProfile({ provider: provider.id, channel, model, operation: 'chat' })?.published
      .status === 'no'
}

export function bindingChatVeto(
  stored: Binding,
  sources: Pick<Sources, 'cards' | 'vault'>,
  owner: string,
) {
  if (!chatModelGuardEnabled()) return noChatModelVeto
  switch (stored.kind) {
    case 'card':
      return chatModelVeto(sources.cards?.resolve(owner, stored))
    case 'vault':
      return stored.managed ? noChatModelVeto : chatModelVeto(sources.vault?.(stored))
    case undefined:
      return chatModelVeto(stored)
    case 'managed':
      return noChatModelVeto
  }
}
