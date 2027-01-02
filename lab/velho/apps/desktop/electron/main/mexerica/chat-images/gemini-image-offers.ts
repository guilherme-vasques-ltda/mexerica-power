import { containsProviderKey } from '../compatible-provider-response.ts'

import { GEMINI_IMAGE_MODEL_URL, GEMINI_SAVED_BASE, geminiImageSpec } from './gemini-image.ts'
import { geminiImageEstimate } from './image-prices.ts'
import { publishedImageOperation } from './image-profile.ts'
import { readImageJson } from './provider-response.ts'

import type { ChatImageScope } from '../../../../shared/mexerica/chat-images.ts'
import type { createGoogleAccess } from '../google-access.ts'
import type { savedDirectVisionCards, VisionSession } from '../vision/cards.ts'
import type { DirectImageOffer } from './direct-offers.ts'

export type GoogleImageAuthority = ReturnType<typeof createGoogleAccess>['authority']
type Card = ReturnType<typeof savedDirectVisionCards>[number]
type GoogleModel = {
  name?: unknown
  inputTokenLimit?: unknown
  outputTokenLimit?: unknown
  supportedGenerationMethods?: unknown
}

export async function geminiImageOffers(
  card: Card,
  owner: VisionSession,
  { teamId }: ChatImageScope,
  signal: AbortSignal,
  send: typeof fetch,
  authorize: GoogleImageAuthority | undefined,
): Promise<DirectImageOffer[]> {
  const {
    engineInstanceId,
    credentialRevision,
    googleAuthority,
    baseUrl,
    type,
    provider: { id: providerId, name },
  } = card

  if (baseUrl !== GEMINI_SAVED_BASE || type !== 'openai-chat') return []
  const context = {
    owner: owner.userId,
    server: owner.api,
    teamId,
    guard: () => signal.throwIfAborted(),
  }
  const declared = () =>
    googleAuthority?.(context) ?? (engineInstanceId && authorize?.(context, engineInstanceId))
  const authority = await declared()

  if (!authority || authority.credentialRevision !== credentialRevision) return []
  const key = await card.readKey()

  if (!key || containsProviderKey(name, key)) return []
  signal.throwIfAborted()
  const response = await send(GEMINI_IMAGE_MODEL_URL, {
    method: 'GET',
    headers: { 'x-goog-api-key': key },
    redirect: 'error',
    cache: 'no-store',
    signal,
  })

  if (!response.ok) {
    await response.body?.cancel()

    return []
  }
  const listing = await readImageJson<GoogleModel>(response, 16_384)
  const { model, credential } = geminiImageSpec

  if (
    listing?.name !== `models/${model}` ||
    !Array.isArray(listing.supportedGenerationMethods) ||
    !listing.supportedGenerationMethods.includes('generateContent')
  )
    return []
  const quote = geminiImageEstimate(listing.inputTokenLimit, listing.outputTokenLimit)
  const latest = await declared()

  if (
    !quote ||
    !latest ||
    latest.termsRevision !== authority.termsRevision ||
    latest.billing !== authority.billing ||
    latest.projectId !== authority.projectId ||
    latest.credentialRevision !== credentialRevision ||
    (await card.readKey()) !== key ||
    signal.aborted
  )
    return []

  return (['create', 'edit'] as const)
    .filter((operation) => publishedImageOperation('google', 'generate-content', model, operation))
    .map((operation) => ({
      providerId,
      name,
      key,
      authorityRevision: authority.termsRevision,
      access: { provider: 'gemini', model, credential, operation },
      payer: { id: authority.projectId, label: name },
      quote,
    }))
}
