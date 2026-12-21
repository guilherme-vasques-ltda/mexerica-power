import { compatibleModels } from '../../local-runtime/compatible-model-list.ts'
import { containsProviderKey } from '../compatible-provider-response.ts'
import { savedDirectVisionCards } from '../vision/cards.ts'

import { geminiImageOffers } from './gemini-image-offers.ts'
import { GROK_IMAGE_BASE, grokImageSpec } from './grok-image.ts'
import { directImagePrice } from './image-prices.ts'
import { publishedImageOperation } from './image-profile.ts'
import { readImageJson } from './provider-response.ts'

import type { ChatImageScope } from '../../../../shared/mexerica/chat-images.ts'
import type { ImageConnections } from '../image-connections.ts'
import type { VisionCard, VisionSession } from '../vision/cards.ts'
import type { DirectImageOffer } from './direct-offers.ts'
import type { GoogleImageAuthority } from './gemini-image-offers.ts'
import type { createMetaImageConnection } from './meta-image-connection.ts'

type KeyInfo = {
  team_id?: unknown
  team_blocked?: unknown
  api_key_blocked?: unknown
  api_key_disabled?: unknown
  acls?: unknown
}

function grokPayer(info: KeyInfo | null) {
  if (
    info?.team_blocked !== false ||
    info.api_key_blocked !== false ||
    info.api_key_disabled !== false
  )
    return
  const { team_id: id, acls } = info

  if (
    typeof id !== 'string' ||
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(id) ||
    !Array.isArray(acls)
  )
    return
  const has = (policy: string, allowed: string) =>
    acls.includes(`api-key:${policy}:${allowed}`) || acls.includes(`api-key:${policy}:*`)

  return has('endpoint', 'image') && has('model', grokImageSpec.model) ? id : undefined
}

async function grokImageOffers(
  card: VisionCard,
  signal: AbortSignal,
  send: typeof fetch,
): Promise<DirectImageOffer[]> {
  if (card.type !== 'openai-chat' || card.baseUrl !== GROK_IMAGE_BASE) return []
  const key = await card.readKey()
  const { id: providerId, name } = card.provider

  if (!key || containsProviderKey(name, key)) return []
  const get = (route: string) =>
    send(`${GROK_IMAGE_BASE}/${route}`, {
      method: 'GET',
      headers: { authorization: `Bearer ${key}` },
      redirect: 'error',
      cache: 'no-store',
      signal,
    })

  signal.throwIfAborted()
  const info = await get('api-key')

  if (!info.ok) {
    await info.body?.cancel()

    return []
  }
  const payerId = grokPayer(await readImageJson<KeyInfo>(info, 16_384))

  if (!payerId) return []
  signal.throwIfAborted()
  const catalog = await get('image-generation-models')

  if (!catalog.ok) {
    await catalog.body?.cancel()

    return []
  }
  const { model, credential } = grokImageSpec
  const listed = await compatibleModels(catalog, key, 'xai-image', true)
  const detail = listed?.details.get(model)

  if (
    !listed?.ids.has(model) ||
    listed.conflicts.has(model) ||
    !detail?.outputs?.includes('image') ||
    !detail.operations?.includes('generate') ||
    (await card.readKey()) !== key ||
    signal.aborted
  )
    return []

  return supportedOperations(detail.inputs).flatMap((operation): DirectImageOffer[] => {
    const quote = directImagePrice('grok', operation)

    return quote
      ? [
          {
            providerId,
            name,
            key,
            access: { provider: 'grok', model, credential, operation },
            payer: { id: payerId, label: name },
            quote,
            qualityPrices: { low: quote, medium: directImagePrice('grok', operation, 'medium') },
          },
        ]
      : []
  })
}

function supportedOperations(inputs: readonly string[] | undefined) {
  return (['create', 'edit'] as const).filter((operation) => {
    if (
      inputs?.length &&
      (!inputs.includes('text') || (operation === 'edit' && !inputs.includes('image')))
    )
      return false

    return publishedImageOperation('xai', 'images', grokImageSpec.model, operation)
  })
}

type Sources = {
  connections?: ImageConnections
  send: typeof fetch
  googleAuthority?: GoogleImageAuthority
  metaImageConnection?: ReturnType<typeof createMetaImageConnection>
}

export async function savedImageOffers(
  { connections, send, googleAuthority, metaImageConnection }: Sources,
  owner: VisionSession,
  scope: ChatImageScope,
  signal: AbortSignal,
): Promise<DirectImageOffer[]> {
  const options: DirectImageOffer[] = []

  for (const card of connections ? savedDirectVisionCards(owner, connections) : []) {
    if (signal.aborted) break
    const load =
      card.baseUrl === GROK_IMAGE_BASE
        ? grokImageOffers(card, signal, send)
        : geminiImageOffers(card, owner, scope, signal, send, googleAuthority)
    const offers = await load.catch(() => [])

    options.push(...offers)
  }
  if (metaImageConnection && !signal.aborted)
    options.push(
      ...(await metaImageConnection.offers({
        owner: owner.userId,
        server: owner.api,
        teamId: scope.teamId,
        signal,
        guard: () => signal.throwIfAborted(),
      })),
    )

  return options
}
