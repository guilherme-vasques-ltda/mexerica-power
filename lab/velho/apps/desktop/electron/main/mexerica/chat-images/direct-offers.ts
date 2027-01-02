import { createHash } from 'node:crypto'

import { CHAT_IMAGE_DIRECT_QUALITIES } from '../../../../shared/mexerica/chat-images.ts'
import { containsProviderKey } from '../compatible-provider-response.ts'

import { knownImagePrice, matchesImageAccess } from './direct-providers.ts'

import type {
  ChatImageDirectDraft,
  ChatImageDirectOption,
  ChatImageDirectQuality,
} from '../../../../shared/mexerica/chat-images.ts'
import type { ImageAccess, ImagePayer, ImagePrice } from './provider-contract.ts'

export type DirectImageOffer = Readonly<{
  providerId: string
  name: string
  key: string
  authorityRevision?: string
  access: ImageAccess
  payer: ImagePayer
  quote: ImagePrice
  qualityPrices?: Partial<Record<ChatImageDirectQuality, ImagePrice>>
}>

export function eligibleDirectOffers(values: readonly DirectImageOffer[]) {
  return values.filter(
    ({ providerId, name, key, access, payer, quote }) =>
      /^[a-f0-9]{64}$/u.test(providerId) &&
      Boolean(name && key && payer.id && payer.label) &&
      matchesImageAccess(access) &&
      knownImagePrice(quote) &&
      !containsProviderKey(name, key) &&
      !containsProviderKey(payer.label, key),
  )
}

export function directOfferView({
  providerId,
  name,
  access,
  qualityPrices,
}: DirectImageOffer): ChatImageDirectOption {
  const qualities =
    access.provider === 'grok' &&
    qualityPrices &&
    CHAT_IMAGE_DIRECT_QUALITIES.filter((quality) => {
      const price = qualityPrices[quality]

      return price && knownImagePrice(price)
    })

  return {
    providerId,
    name,
    provider: access.provider,
    model: access.model,
    operation: access.operation,
    ...(qualities && qualities.length > 0 && { qualities }),
  }
}

export function directOfferFor(offers: readonly DirectImageOffer[], draft: ChatImageDirectDraft) {
  const matches = offers.filter(
    ({ providerId, access }) =>
      providerId === draft.providerId &&
      access.model === draft.model &&
      access.operation === (draft.sourceId ? 'edit' : 'create'),
  )

  if (matches.length !== 1) return undefined
  const route = matches[0]

  if (route.access.provider !== 'grok' || !route.qualityPrices)
    return draft.quality === undefined ? route : undefined
  const quality = draft.quality ?? 'low'
  const quote = route.qualityPrices[quality]

  if (!quote || !knownImagePrice(quote)) return undefined

  return { ...route, access: { ...route.access, quality }, quote }
}

export function directOfferBinding({
  providerId,
  key,
  authorityRevision,
  access,
  payer,
  quote,
}: DirectImageOffer) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        providerId,
        key,
        authorityRevision,
        access.provider,
        access.credential,
        access.model,
        access.operation,
        access.quality,
        payer.id,
        payer.label,
        quote.revision,
        quote.usdMicros,
        quote.basis,
      ]),
    )
    .digest('hex')
}
