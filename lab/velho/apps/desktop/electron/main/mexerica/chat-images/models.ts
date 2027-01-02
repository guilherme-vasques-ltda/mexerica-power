import { CHAT_IMAGE_MODELS } from '../../../../shared/mexerica/chat-images.ts'
import { compatibleBaseUrl, isOfficialOpenAi } from '../compatible-provider-bridge.ts'
import { containsProviderKey } from '../compatible-provider-response.ts'

import { openAiAdvancedImageCapabilities } from './advanced-image-capabilities.ts'

import type { ChatImageCatalog, ChatImageModel } from '../../../../shared/mexerica/chat-images.ts'
import type { ModelDiscovery } from '../engine/provider-checks.ts'
import type { VisionCard } from '../vision/cards.ts'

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

export function abortable<T>(work: Promise<T>, signal: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(new Error('Image request ended'))

    if (signal.aborted) stop()
    else signal.addEventListener('abort', stop, { once: true })
    void work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop))
  })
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

export async function imageModelCatalog(
  cards: VisionCard[],
  discover: ChatImageDiscovery,
  signal: AbortSignal,
): Promise<Pick<ChatImageCatalog, 'providers' | 'modelAccess'>> {
  const providers: ChatImageCatalog['providers'] = []
  let modelAccess: ChatImageCatalog['modelAccess']

  for (const card of cards) {
    const { id, name } = card.provider

    try {
      const key = await abortable(card.readKey(), signal)

      if (!key || containsProviderKey(name, key)) continue
      const result = await abortable(
        discoverChatImageModels(discover, card.baseUrl, key, signal),
        signal,
      )

      if (result.models.length) {
        if ((await abortable(card.readKey(), signal)) === key) {
          providers.push({
            id,
            name,
            models: result.models,
            capabilities: Object.fromEntries(
              result.models.map((model) => [
                model,
                (['create', 'edit'] as const).flatMap(
                  (operation) => openAiAdvancedImageCapabilities(model, operation) ?? [],
                ),
              ]),
            ),
          })
        }
      } else if (result.availability === 'denied') {
        modelAccess ??= 'denied'
      } else if (result.availability === 'complete') {
        modelAccess ??= 'no_models'
      } else {
        modelAccess = 'check_failed'
      }
    } catch {
      modelAccess = 'check_failed'
    }
    if (signal.aborted) break
  }

  return { providers, ...(!providers.length && modelAccess ? { modelAccess } : {}) }
}
