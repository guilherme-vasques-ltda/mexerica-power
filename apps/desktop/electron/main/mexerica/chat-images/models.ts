import { CHAT_IMAGE_MODELS } from '../../../../shared/mexerica/chat-images.ts'
import { compatibleBaseUrl, isOfficialOpenAi } from '../compatible-provider-bridge.ts'

import type { ChatImageModel } from '../../../../shared/mexerica/chat-images.ts'
import type { ModelDiscovery } from '../engine/provider-checks.ts'

export type ChatImageDiscoveryInput = {
  baseUrl: string
  apiKey: string
  protocol: 'openai-chat'
}

export type ChatImageDiscovery = (
  input: ChatImageDiscoveryInput,
  signal: AbortSignal,
) => Promise<Pick<ModelDiscovery, 'status' | 'completeness' | 'models'>>

type ChatImageModels = {
  models: ChatImageModel[]
  availability: 'complete' | 'denied' | 'unknown'
}

export async function discoverChatImageModels(
  discover: ChatImageDiscovery,
  baseUrl: string,
  apiKey: string,
  signal: AbortSignal,
): Promise<ChatImageModels> {
  if (!isOfficialOpenAi(baseUrl)) return { models: [], availability: 'denied' }
  signal.throwIfAborted()
  const result = await discover(
    { baseUrl: compatibleBaseUrl(baseUrl), apiKey, protocol: 'openai-chat' },
    signal,
  )

  signal.throwIfAborted()
  if (result.completeness === 'denied') return { models: [], availability: 'denied' }
  if (result.status !== 'ok' || !result.models) return { models: [], availability: 'unknown' }
  const exposed = new Set(result.models)

  return {
    models: CHAT_IMAGE_MODELS.filter((model) => exposed.has(model)),
    availability: result.completeness === 'complete' ? 'complete' : 'unknown',
  }
}
