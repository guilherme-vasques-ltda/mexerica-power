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
import type { createDirectImageOptions } from './direct-image-options.ts'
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
}: Options) {
  function saveAttachment(
    conversation: string,
    bytes: Buffer,
    access: ChatImageAccess,
    signal: AbortSignal,
    origin?: ChatImageOrigin,
  ): ChatImageResult {
    signal.throwIfAborted()
    try {
      const attachment = store.save(conversation, bytes, origin)

      return access === 'allowed'
        ? { ok: true, attachment }
        : { ok: false, reason: 'saved_pending_access' }
    } catch {
      return storageFailed
    }
  }

  async function saveDirect(
    job: ImageWork & { binding: string },
    signal: AbortSignal,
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
    const reply = await abortable(
      directImageAdapters[access.provider](
        {
          key: route.key,
          model: draft.model,
          prompt: draft.prompt,
          source: input.source,
          signal,
          evidence: { access, payer, quote, consent: { ...quote, payerId: payer.id } },
        },
        send,
      ),
      signal,
    )

    if (!reply.ok) return reply
    const allowed = await abortable(authorize(owner, scope), signal)

    if (allowed === 'denied' || !(await verifiedRoute())) return unavailable

    return saveAttachment(conversation, reply.bytes, allowed, signal, {
      provider: access.provider,
      model: access.model,
      operation: access.operation,
    })
  }

  async function saveOpenAi(
    job: ImageWork & { draft: ChatImageDraft },
    signal: AbortSignal,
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

    if (!key || !eligible()) return unavailable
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
    const reply = await abortable(
      requestChatImage(
        {
          baseUrl: card.baseUrl,
          key,
          model: draft.model,
          prompt: draft.prompt,
          source: input.source,
          signal,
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

    return saveAttachment(conversation, reply.bytes, access, signal)
  }

  return (job: ImageWork, signal: AbortSignal) =>
    job.binding !== undefined ? saveDirect(job, signal) : saveOpenAi(job, signal)
}
