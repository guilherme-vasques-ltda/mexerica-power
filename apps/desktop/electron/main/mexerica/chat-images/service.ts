import { randomUUID } from 'node:crypto'

import { engineProtocol } from '../engine/policy.ts'

import { createAdvancedImageWork } from './advanced-image-work.ts'
import { createDirectImageOptions } from './direct-image-options.ts'
import { createImageDispatch } from './image-dispatch.ts'
import { imageDraft, imageId, imageScope } from './input.ts'
import { abortable, imageModelCatalog } from './models.ts'
import { imageProgress, interruptedImage } from './provider-contract.ts'
import { savedImageOffers } from './saved-offers.ts'
import { imageConversation } from './store.ts'

import type { ChatImageProgressEvent } from '../../../../shared/mexerica/chat-image-advanced.ts'
import type {
  ChatImageCatalog,
  ChatImageDirectDraft,
  ChatImageDraft,
  ChatImagePrepared,
  ChatImageResult,
  ChatImageScope,
} from '../../../../shared/mexerica/chat-images.ts'
import type { SignedIn } from '../../../account-request.ts'
import type { ImageConnections } from '../image-connections.ts'
import type { VisionCard } from '../vision/cards.ts'
import type { ChatImageAccess } from './access.ts'
import type { AdvancedWork } from './advanced-image-work.ts'
import type { DirectImageOffer } from './direct-offers.ts'
import type { GoogleImageAuthority } from './gemini-image-offers.ts'
import type { createMetaImageConnection } from './meta-image-connection.ts'
import type { ChatImageDiscovery } from './models.ts'
import type { createChatImageStore } from './store.ts'

type Owner = SignedIn & { userId: string }
export type ImageScope = { owner: Owner; scope: ChatImageScope; conversation: string }
export type ImageWork = ImageScope &
  (
    | { draft: ChatImageDraft; binding?: undefined; advanced?: AdvancedWork }
    | { draft: ChatImageDirectDraft; binding: string }
  )
export type QueueImage = (windowId: number, info: ImageWork) => ChatImagePrepared
type Job = ImageWork & { id: string; cancel: AbortController; expiresAt: number }
export type ChatImageServiceOptions = {
  session: () => Owner | null
  cards: (owner: Owner) => VisionCard[]
  authorize: (owner: Owner, scope: ChatImageScope) => Promise<ChatImageAccess>
  discover: ChatImageDiscovery
  connections?: ImageConnections
  googleAuthority?: GoogleImageAuthority
  metaImageConnection?: ReturnType<typeof createMetaImageConnection>
  directOffers?: (
    owner: Owner,
    scope: ChatImageScope,
    signal: AbortSignal,
  ) => Promise<readonly DirectImageOffer[]>
  store: ReturnType<typeof createChatImageStore>
  send?: typeof fetch
  now?: () => number
  timeoutMs?: number
}

const unavailable = { ok: false, reason: 'unavailable' } as const
const invalid = { ok: false, reason: 'invalid' } as const
const busy = { ok: false, reason: 'busy' } as const
const expired = { ok: false, reason: 'expired' } as const
const standardTimeoutMs = 120_000
const advancedTimeoutMs = 300_000

function sameAccount(a: Owner | null, b: Owner) {
  return a?.api === b.api && a.userId === b.userId && a.epoch === b.epoch && !b.signal.aborted
}

export function createChatImageService({
  session,
  cards,
  authorize,
  discover,
  connections,
  googleAuthority,
  metaImageConnection,
  store,
  send = fetch,
  now = () => performance.now(),
  timeoutMs,
  directOffers = (connections ?? metaImageConnection) &&
    ((owner, scope, signal) =>
      savedImageOffers(
        { connections, send, googleAuthority, metaImageConnection },
        owner,
        scope,
        signal,
      )),
}: ChatImageServiceOptions) {
  const pending = new Map<number, Job>()
  const active = new Map<number, Job>()
  const listings = new Map<number, AbortController>()

  const catalog = (owner: Owner) =>
    cards(owner).filter(
      (card) =>
        engineProtocol({ protocol: card.type, baseUrl: card.baseUrl }, false) ===
        'openai-responses',
    )
  const find = (owner: Owner, draft: Pick<ChatImageDraft, 'providerId'>) =>
    catalog(owner).find(({ provider }) => provider.id === draft.providerId)
  const current = (owner: Owner) => sameAccount(session(), owner)
  const scopeFor = async (input: unknown) => {
    const owner = session()
    const scope = imageScope(input)

    return owner &&
      scope &&
      current(owner) &&
      (await authorize(owner, scope)) === 'allowed' &&
      current(owner)
      ? { owner, scope, conversation: imageConversation(owner, scope) }
      : null
  }

  const direct = createDirectImageOptions({ directOffers, store, current, scopeFor, queue })
  const advanced = createAdvancedImageWork({ store, now, session, scopeFor, find, queue })
  const dispatch = createImageDispatch({
    authorize,
    discover,
    store,
    send,
    current,
    find,
    direct,
    advanced,
  })

  async function list(input: unknown, windowId = 0): Promise<ChatImageCatalog | null> {
    const controller = new AbortController()

    listings.get(windowId)?.abort()
    listings.set(windowId, controller)
    try {
      const scoped = await abortable(scopeFor(input), controller.signal)

      if (!scoped || !store.available()) return null
      const { owner, conversation } = scoped
      const signal = AbortSignal.any([controller.signal, owner.signal, AbortSignal.timeout(10_000)])
      const modelCatalog = await imageModelCatalog(catalog(owner), discover, signal)

      if (
        !current(owner) ||
        controller.signal.aborted ||
        (await abortable(authorize(owner, scoped.scope), controller.signal)) !== 'allowed' ||
        !current(owner)
      )
        return null

      return { ...modelCatalog, attachments: store.list(conversation) }
    } catch {
      return null
    } finally {
      if (listings.get(windowId) === controller) listings.delete(windowId)
    }
  }

  function prepare(windowId: number, input: unknown, selection: unknown): ChatImagePrepared {
    const owner = session()
    const scope = imageScope(input)
    const draft = imageDraft(selection)

    if (!scope || !draft) return invalid
    if (!owner || !current(owner) || !store.available() || !find(owner, draft)) return unavailable
    direct.cancel(windowId)

    return queue(windowId, { owner, scope, conversation: imageConversation(owner, scope), draft })
  }

  function queue(windowId: number, info: ImageWork): ChatImagePrepared {
    if (active.size) return busy
    for (const [id, job] of pending)
      if (job.expiresAt <= now() || !current(job.owner)) pending.delete(id)
    if (pending.size >= 32 && !pending.has(windowId)) return busy
    const id = randomUUID()

    pending.set(windowId, {
      id,
      ...info,
      cancel: new AbortController(),
      expiresAt: now() + 2 * 60_000,
    })

    return { ok: true, approvalId: id }
  }

  async function run(
    windowId: number,
    id: unknown,
    notify?: (event: ChatImageProgressEvent) => void,
  ): Promise<ChatImageResult> {
    const job = pending.get(windowId)

    if (!job || job.id !== id) return expired
    pending.delete(windowId)
    if (job.expiresAt <= now()) return expired
    if (active.size) return busy
    const deadline = AbortSignal.timeout(
      timeoutMs ?? ('advanced' in job && job.advanced ? advancedTimeoutMs : standardTimeoutMs),
    )
    const signal = AbortSignal.any([job.owner.signal, job.cancel.signal, deadline])
    const progress = imageProgress(job.id, now, () => !signal.aborted && current(job.owner), notify)

    active.set(windowId, job)
    try {
      return await dispatch(job, signal, progress)
    } catch {
      return interruptedImage(deadline, job.cancel.signal, current(job.owner))
    } finally {
      active.delete(windowId)
    }
  }

  return {
    list,
    listDirect: direct.list,
    prepare,
    prepareDirect: direct.prepare,
    prepareAdvanced: advanced.prepare,
    pickReferences: advanced.pick,
    referencePreview: advanced.preview,
    releaseReferences: advanced.release,
    abandon(windowId: number, input: unknown) {
      const owner = session()
      const scope = imageScope(input)

      if (!owner || !scope) return
      const conversation = imageConversation(owner, scope)
      const running = active.get(windowId)

      if (pending.get(windowId)?.conversation === conversation) pending.delete(windowId)
      if (running?.conversation === conversation) running.cancel.abort()
      advanced.cancel(windowId, conversation)
      direct.cancel(windowId)
    },
    run,
    async read(input: unknown, id: unknown): Promise<Uint8Array<ArrayBuffer> | null> {
      try {
        const scoped = imageId(id) && (await scopeFor(input))
        const bytes = scoped ? store.read(scoped.conversation, id) : null

        return bytes ? Uint8Array.from(bytes) : null
      } catch {
        return null
      }
    },
    async remove(input: unknown, id: unknown) {
      try {
        const scoped = imageId(id) && (await scopeFor(input))

        return Boolean(scoped && store.remove(scoped.conversation, id))
      } catch {
        return false
      }
    },
    cancel(windowId: number, id?: string) {
      const waiting = pending.get(windowId)
      const running = active.get(windowId)

      if (waiting && (id === undefined || waiting.id === id)) pending.delete(windowId)
      if (running && (id === undefined || running.id === id)) running.cancel.abort()
      if (id === undefined) {
        listings.get(windowId)?.abort()
        direct.cancel(windowId)
        advanced.cancel(windowId)
      }
    },
    refresh() {
      for (const job of active.values()) {
        const valid = job.binding !== undefined ? current(job.owner) : find(job.owner, job.draft)

        if (!valid) job.cancel.abort()
      }
    },
    invalidateProvider(providerId: string) {
      for (const [id, job] of pending) if (job.draft.providerId === providerId) pending.delete(id)
      for (const job of active.values()) if (job.draft.providerId === providerId) job.cancel.abort()
    },
    clear(owner: Owner, scope: ChatImageScope) {
      const conversation = imageConversation(owner, scope)

      for (const [id, job] of pending) if (job.conversation === conversation) pending.delete(id)
      for (const job of active.values()) if (job.conversation === conversation) job.cancel.abort()
      advanced.clearOwner({ owner, scope, conversation })
      store.clear(conversation)
    },
    close() {
      pending.clear()
      for (const job of active.values()) job.cancel.abort()
      for (const listing of listings.values()) listing.abort()
      direct.close()
      advanced.close()
    },
  }
}
