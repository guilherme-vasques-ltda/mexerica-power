import { CHAT_IMAGE_PROMPT_LIMIT } from '../../../../shared/mexerica/chat-images.ts'
import { containsProviderKey } from '../compatible-provider-response.ts'

import { geminiImageSpec, geminiImageWire } from './gemini-image.ts'
import { grokImageSpec, grokImageWire } from './grok-image.ts'
import { metaImageSpec, metaImageWire } from './meta-image.ts'
import { cleanChatImage, directImageFailure } from './provider-response.ts'

import type {
  ChatImageAdapter,
  DirectImageProvider,
  DirectImageRequest,
  ImageAccess,
  ImagePrice,
  ImageWire,
} from './provider-contract.ts'

export const directImageSpecs = {
  gemini: geminiImageSpec,
  meta: metaImageSpec,
  grok: grokImageSpec,
} as const

export function matchesImageAccess(access: ImageAccess) {
  const spec = directImageSpecs[access.provider]

  return (
    spec.model === access.model &&
    spec.credential === access.credential &&
    (access.quality === undefined || access.provider === 'grok')
  )
}

export function knownImagePrice(quote: ImagePrice) {
  return Boolean(quote.revision) && Number.isSafeInteger(quote.usdMicros) && quote.usdMicros > 0
}

function isAuthorized(provider: DirectImageProvider, request: DirectImageRequest) {
  const { access, payer, quote, consent } = request.evidence

  return (
    access.provider === provider &&
    access.model === request.model &&
    access.operation === (request.source ? 'edit' : 'create') &&
    matchesImageAccess(access) &&
    Boolean(payer.id && payer.label) &&
    knownImagePrice(quote) &&
    consent.payerId === payer.id &&
    consent.revision === quote.revision &&
    consent.usdMicros === quote.usdMicros &&
    consent.basis === quote.basis
  )
}

function directAdapter(
  provider: DirectImageProvider,
  wire: ImageWire,
): ChatImageAdapter<DirectImageRequest> {
  return async (request, send) => {
    const { key, prompt, signal, source } = request

    if (
      !key ||
      !prompt.trim() ||
      prompt.length > CHAT_IMAGE_PROMPT_LIMIT ||
      containsProviderKey(prompt, key)
    )
      return { ok: false, reason: 'invalid' }
    if (!isAuthorized(provider, request)) return { ok: false, reason: 'unavailable' }
    const image = source && cleanChatImage(source)

    if (source && !image) return { ok: false, reason: 'invalid' }
    signal.throwIfAborted()
    const { url, headers, body } = wire.request(request, image)
    const response = await send(url, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      redirect: 'error',
      signal,
      body: JSON.stringify(body),
    })

    signal.throwIfAborted()
    if (!response.ok) return directImageFailure(response)
    const { refused, bytes } = await wire.result(response)

    signal.throwIfAborted()

    if (refused) return { ok: false, reason: 'refused' }

    return bytes ? { ok: true, bytes } : { ok: false, reason: 'failed' }
  }
}

export const directImageAdapters = {
  gemini: directAdapter('gemini', geminiImageWire),
  meta: directAdapter('meta', metaImageWire),
  grok: directAdapter('grok', grokImageWire),
} as const
