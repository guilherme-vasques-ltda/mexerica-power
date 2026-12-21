import {
  directOfferBinding,
  directOfferFor,
  directOfferView,
  eligibleDirectOffers,
} from './direct-offers.ts'
import { directImageDraft, imageScope } from './input.ts'
import { abortable } from './models.ts'

import type {
  ChatImageDirectOption,
  ChatImageDirectPrepared,
} from '../../../../shared/mexerica/chat-images.ts'
import type { DirectImageOffer } from './direct-offers.ts'
import type { ChatImageServiceOptions, ImageScope, QueueImage } from './service.ts'

const unavailable = { ok: false, reason: 'unavailable' } as const
const invalid = { ok: false, reason: 'invalid' } as const

type Options = Pick<ChatImageServiceOptions, 'directOffers' | 'store'> & {
  current: (owner: ImageScope['owner']) => boolean
  scopeFor: (input: unknown) => Promise<ImageScope | null>
  queue: QueueImage
}

export function createDirectImageOptions({
  directOffers,
  store,
  current,
  scopeFor,
  queue,
}: Options) {
  const previews = new Map<number, AbortController>()

  async function available(
    { owner, scope }: ImageScope,
    signal: AbortSignal,
  ): Promise<DirectImageOffer[]> {
    return directOffers
      ? eligibleDirectOffers(await abortable(directOffers(owner, scope, signal), signal))
      : []
  }

  async function list(input: unknown): Promise<ChatImageDirectOption[]> {
    if (!directOffers) return []
    try {
      const timeout = AbortSignal.timeout(10_000)
      const scope = await abortable(scopeFor(input), timeout)

      if (!scope || !store.available()) return []
      const signal = AbortSignal.any([scope.owner.signal, timeout])
      const offers = await available(scope, signal)

      return current(scope.owner) && !signal.aborted ? offers.map(directOfferView) : []
    } catch {
      return []
    }
  }

  async function prepare(
    windowId: number,
    input: unknown,
    selection: unknown,
  ): Promise<ChatImageDirectPrepared> {
    const draft = directImageDraft(selection)

    if (!draft || !imageScope(input)) return invalid
    if (!directOffers) return unavailable
    const controller = new AbortController()

    previews.get(windowId)?.abort()
    previews.set(windowId, controller)
    try {
      const timeout = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)])
      const scoped = await abortable(scopeFor(input), timeout)

      if (!scoped || !store.available()) return unavailable
      const signal = AbortSignal.any([scoped.owner.signal, timeout])
      const route = directOfferFor(await available(scoped, signal), draft)

      if (!route || !current(scoped.owner) || signal.aborted) return unavailable
      if (
        draft.sourceId &&
        !store.list(scoped.conversation).some(({ id }) => id === draft.sourceId)
      )
        return invalid
      const result = queue(windowId, { ...scoped, draft, binding: directOfferBinding(route) })

      return result.ok
        ? {
            ...result,
            quote: {
              ...directOfferView(route),
              payerLabel: route.payer.label,
              usdMicros: route.quote.usdMicros,
              ...(route.access.quality && { quality: route.access.quality }),
              ...(route.quote.basis && { basis: route.quote.basis }),
            },
          }
        : result
    } catch {
      return unavailable
    } finally {
      if (previews.get(windowId) === controller) previews.delete(windowId)
    }
  }

  return {
    available,
    list,
    prepare,
    cancel: (windowId: number) => previews.get(windowId)?.abort(),
    close: () => {
      for (const preview of previews.values()) preview.abort()
    },
  }
}
