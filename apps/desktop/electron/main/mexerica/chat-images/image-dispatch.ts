import { sameAdvancedKey } from './advanced-image-work.ts'
import { directOfferBinding, directOfferFor } from './direct-offers.ts'
import { directImageAdapters } from './direct-providers.ts'
import { abortable, discoverChatImageModels } from './models.ts'
import { requestChatImage } from './provider.ts'

import type {
  ChatImageDraft,
  ChatImageFailure,
  ChatImageOrigin,
  ChatImageResult,
} from '../../../../shared/mexerica/chat-images.ts'
import type { VisionCard } from '../vision/cards.ts'
import type { ChatImageAccess } from './access.ts'
import type { createAdvancedImageWork } from './advanced-image-work.ts'
import type { createDirectImageOptions } from './direct-image-options.ts'
import type { ImageProgress } from './provider-contract.ts'
import type { ChatImageServiceOptions, ImageScope, ImageWork } from './service.ts'

const unavailable = { ok: false, reason: 'unavailable' } as const
const invalid = { ok: false, reason: 'invalid' } as const
const storageFailed = { ok: false, reason: 'storage_failed' } as const

type Store = ChatImageServiceOptions['store']
type Options = Pick<ChatImageServiceOptions, 'authorize' | 'discover' | 'store'> & {
  send: typeof fetch
  current: (owner: ImageScope['owner']) => boolean
  find: (
    owner: ImageScope['owner'],
    draft: Pick<ChatImageDraft, 'providerId'>,
  ) => VisionCard | undefined
  direct: ReturnType<typeof createDirectImageOptions>
  advanced: ReturnType<typeof createAdvancedImageWork>
}

function sourceFor(
  store: Store,
  { conversation, draft: { sourceId } }: ImageWork,
): { ok: true; source: Buffer | null } | ChatImageFailure {
  try {
    if (!store.reserve(conversation)) return { ok: false, reason: 'storage_limit' }
    const source = sourceId ? store.read(conversation, sourceId) : null

    return sourceId && !source ? invalid : { ok: true, source }
  } catch {
    return storageFailed
  }
}

export function createImageDispatch({
  authorize,
  discover,
  store,
  send,
  current,
  find,
  direct,
  advanced,
}: Options) {
  function saveAttachment(
    conversation: string,
    bytes: Buffer,
    access: ChatImageAccess,
    signal: AbortSignal,
    details: { origin?: ChatImageOrigin; comparisonSourceId?: string },
  ): ChatImageResult {
    signal.throwIfAborted()
    try {
      const attachment = store.save(conversation, bytes, details.origin)

      return access === 'allowed'
        ? {
            ok: true,
            attachment,
            ...(details.comparisonSourceId && { comparisonSourceId: details.comparisonSourceId }),
          }
        : { ok: false, reason: 'saved_pending_access' }
    } catch {
      return storageFailed
    }
  }

  async function saveDirect(
    job: ImageWork & { binding: string },
    signal: AbortSignal,
    progress?: ImageProgress,
  ): Promise<ChatImageResult> {
    const { owner, scope, draft, conversation, binding } = job

    if (!current(owner) || (await abortable(authorize(owner, scope), signal)) !== 'allowed')
      return unavailable
    const input = sourceFor(store, job)

    if (!input.ok) return input
    const verifiedRoute = async () => {
      const route = directOfferFor(await direct.available(job, signal), draft)

      return current(owner) && route && directOfferBinding(route) === binding ? route : null
    }

    if ((await abortable(authorize(owner, scope), signal)) !== 'allowed') return unavailable
    const route = await verifiedRoute()

    if (!route) return unavailable
    if (draft.sourceId && !store.list(conversation).some(({ id }) => id === draft.sourceId))
      return invalid
    const { access, payer, quote } = route

    progress?.('uploading')
    signal.throwIfAborted()
    const sending = directImageAdapters[access.provider](
      {
        key: route.key,
        model: draft.model,
        prompt: draft.prompt,
        source: input.source,
        signal,
        evidence: { access, payer, quote, consent: { ...quote, payerId: payer.id } },
      },
      send,
    )

    progress?.('generating')
    const reply = await abortable(sending, signal)

    if (!reply.ok) return reply
    const allowed = await abortable(authorize(owner, scope), signal)

    if (allowed === 'denied' || !(await verifiedRoute())) return unavailable

    progress?.('saving')

    return saveAttachment(conversation, reply.bytes, allowed, signal, {
      origin: { provider: access.provider, model: access.model, operation: access.operation },
      comparisonSourceId: draft.sourceId,
    })
  }

  async function saveOpenAi(
    job: Extract<ImageWork, { binding?: undefined }>,
    signal: AbortSignal,
    progress?: ImageProgress,
  ): Promise<ChatImageResult> {
    const { owner, scope, draft, conversation } = job
    const card = find(owner, draft)
    const eligible = () => current(owner) && Boolean(find(owner, draft))

    if (
      !card ||
      !current(owner) ||
      (await abortable(authorize(owner, scope), signal)) !== 'allowed'
    )
      return unavailable
    const input = sourceFor(store, job)

    if (!input.ok) return input
    const key = await abortable(card.readKey(), signal)

    if (!key || !eligible() || (job.advanced && !sameAdvancedKey(key, job.advanced)))
      return unavailable
    const discovery = AbortSignal.any([signal, AbortSignal.timeout(10_000)])
    const models = await abortable(
      discoverChatImageModels(discover, card.baseUrl, key, discovery),
      discovery,
    )

    if (!models.models.includes(draft.model))
      return {
        ok: false,
        reason: models.availability === 'unknown' ? 'discovery_unknown' : 'model_unavailable',
      }
    if (
      !eligible() ||
      (await abortable(authorize(owner, scope), signal)) !== 'allowed' ||
      (await abortable(card.readKey(), signal)) !== key ||
      !eligible()
    )
      return unavailable
    if (draft.sourceId && !store.list(conversation).some(({ id }) => id === draft.sourceId))
      return invalid
    const references = job.advanced ? await advanced.read(job, job.advanced, signal) : null

    if (job.advanced && !references) return invalid
    if (
      job.advanced &&
      ((await abortable(authorize(owner, scope), signal)) !== 'allowed' ||
        (await abortable(card.readKey(), signal)) !== key ||
        !eligible())
    )
      return unavailable
    const galleryReferences = job.advanced?.references.filter(({ kind }) => kind === 'gallery')

    if (galleryReferences?.length) {
      const present = new Set(store.list(conversation).map(({ id }) => id))

      if (!galleryReferences.every(({ id }) => present.has(id))) return invalid
    }
    const reply = await abortable(
      requestChatImage(
        {
          baseUrl: card.baseUrl,
          key,
          model: draft.model,
          prompt: draft.prompt,
          source: input.source,
          signal,
          progress,
          advanced:
            job.advanced && references
              ? {
                  size: job.advanced.output,
                  references,
                  allowPreview: async () =>
                    eligible() &&
                    (await abortable(authorize(owner, scope), signal)) === 'allowed' &&
                    eligible(),
                }
              : undefined,
        },
        send,
      ),
      signal,
    )

    if (!reply.ok) return reply
    if (!eligible()) return unavailable
    const access = await abortable(authorize(owner, scope), signal)

    if (access === 'denied' || (await abortable(card.readKey(), signal)) !== key || !eligible())
      return unavailable

    progress?.('saving')

    const onlyReference = job.advanced?.references.length === 1 ? galleryReferences?.[0] : undefined

    return saveAttachment(conversation, reply.bytes, access, signal, {
      comparisonSourceId: job.advanced ? onlyReference?.id : draft.sourceId,
    })
  }

  return (job: ImageWork, signal: AbortSignal, progress?: ImageProgress) => {
    progress?.('preparing_references')

    return job.binding !== undefined
      ? saveDirect(job, signal, progress)
      : saveOpenAi(job, signal, progress)
  }
}
