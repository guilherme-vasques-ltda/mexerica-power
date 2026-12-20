import { createHash } from 'node:crypto'

import { containsProviderKey } from '../compatible-provider-response.ts'

import { knownImagePrice, matchesImageAccess } from './direct-providers.ts'

import type {
  ChatImageDirectDraft,
  ChatImageDirectOption,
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
}: DirectImageOffer): ChatImageDirectOption {
  return {
    providerId,
    name,
    provider: access.provider,
    model: access.model,
    operation: access.operation,
  }
}

export function directOfferFor(offers: readonly DirectImageOffer[], draft: ChatImageDirectDraft) {
  const matches = offers.filter(
    ({ providerId, access }) =>
      providerId === draft.providerId &&
      access.model === draft.model &&
      access.operation === (draft.sourceId ? 'edit' : 'create'),
  )

  return matches.length === 1 ? matches[0] : undefined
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
        payer.id,
        payer.label,
        quote.revision,
        quote.usdMicros,
        quote.basis,
      ]),
    )
    .digest('hex')
}
