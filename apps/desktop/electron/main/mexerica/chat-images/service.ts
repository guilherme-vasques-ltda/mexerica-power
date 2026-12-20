import { randomUUID } from 'node:crypto'

import { CHAT_IMAGE_MODELS } from '../../../../src/mexerica/chat-images/contract.ts'
import { containsProviderKey } from '../compatible-provider-response.ts'
import { engineProtocol } from '../engine/policy.ts'

import { imageDraft, imageId, imageScope } from './input.ts'
import { requestChatImage } from './provider.ts'
import { imageConversation } from './store.ts'

import type {
  ChatImageCatalog,
  ChatImageDraft,
  ChatImageFailure,
  ChatImagePrepared,
  ChatImageResult,
  ChatImageScope,
} from '../../../../src/mexerica/chat-images/contract.ts'
import type { SignedIn } from '../../../account-request.ts'
import type { VisionCard } from '../vision/cards.ts'
import type { createChatImageStore } from './store.ts'

type Owner = SignedIn & { userId: string }
type Job = {
  id: string
  owner: Owner
  scope: ChatImageScope
  conversation: string
  draft: ChatImageDraft
  cancel: AbortController
  expiresAt: number
}
type Options = {
  session: () => Owner | null
  cards: (owner: Owner) => VisionCard[]
  authorize: (owner: Owner, scope: ChatImageScope) => Promise<boolean>
  store: ReturnType<typeof createChatImageStore>
  send?: typeof fetch
  now?: () => number
  timeoutMs?: number
}

const unavailable = { ok: false, reason: 'unavailable' } as const
const invalid = { ok: false, reason: 'invalid' } as const
const busy = { ok: false, reason: 'busy' } as const
const expired = { ok: false, reason: 'expired' } as const
const storageFailed = { ok: false, reason: 'storage_failed' } as const

function sourceFor(
  store: Options['store'],
  { conversation, draft: { sourceId } }: Job,
): { ok: true; source: Buffer | null } | ChatImageFailure {
  try {
    if (!store.reserve(conversation)) return { ok: false, reason: 'storage_limit' }
    const source = sourceId ? store.read(conversation, sourceId) : null

    return sourceId && !source ? invalid : { ok: true, source }
  } catch {
    return storageFailed
  }
}

function interrupted(job: Job, deadline: AbortSignal, current: boolean): ChatImageFailure {
  if (deadline.aborted) return { ok: false, reason: 'timeout' }
  if (job.cancel.signal.aborted) return { ok: false, reason: 'cancelled' }
  if (!current) return unavailable

  return { ok: false, reason: 'failed' }
}

function abortable<T>(work: Promise<T>, signal: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(new Error('Image request ended'))

    if (signal.aborted) stop()
    else signal.addEventListener('abort', stop, { once: true })
    void work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop))
  })
}

function sameAccount(a: Owner | null, b: Owner) {
  return a?.api === b.api && a.userId === b.userId && a.epoch === b.epoch && !b.signal.aborted
}

export function createChatImageService({
  session,
  cards,
  authorize,
  store,
  send = fetch,
  now = () => performance.now(),
  timeoutMs = 120_000,
}: Options) {
  const pending = new Map<number, Job>()
  const active = new Map<number, Job>()

  const catalog = (owner: Owner) =>
    cards(owner).flatMap((card) => {
      if (
        engineProtocol({ protocol: card.type, baseUrl: card.baseUrl }, false) !== 'openai-responses'
      )
        return []
      const models = CHAT_IMAGE_MODELS.filter((model) => card.provider.models.includes(model))

      return models.length
        ? [{ ...card, provider: { id: card.provider.id, name: card.provider.name, models } }]
        : []
    })
  const find = (owner: Owner, draft: ChatImageDraft) =>
    catalog(owner).find(
      ({ provider }) => provider.id === draft.providerId && provider.models.includes(draft.model),
    )
  const current = (owner: Owner) => sameAccount(session(), owner)
  const scopeFor = async (input: unknown) => {
    const owner = session()
    const scope = imageScope(input)

    return owner && scope && current(owner) && (await authorize(owner, scope)) && current(owner)
      ? { owner, scope, conversation: imageConversation(owner, scope) }
      : null
  }

  async function list(input: unknown): Promise<ChatImageCatalog | null> {
    try {
      const scoped = await scopeFor(input)

      if (!scoped || !store.available()) return null
      const { owner, conversation } = scoped
      const signal = AbortSignal.any([owner.signal, AbortSignal.timeout(10_000)])
      const providers = []

      for (const card of catalog(owner)) {
        const key = await abortable(card.readKey(), signal)

        if (key && !containsProviderKey(JSON.stringify(card.provider), key))
          providers.push(card.provider)
      }
      if (!current(owner)) return null

      return { providers, attachments: store.list(conversation) }
    } catch {
      return null
    }
  }

  function prepare(windowId: number, input: unknown, selection: unknown): ChatImagePrepared {
    const owner = session()
    const scope = imageScope(input)
    const draft = imageDraft(selection)

    if (!scope || !draft) return invalid
    if (!owner || !current(owner) || !store.available() || !find(owner, draft)) return unavailable
    if (active.size) return busy
    for (const [id, job] of pending)
      if (job.expiresAt <= now() || !current(job.owner)) pending.delete(id)
    if (pending.size >= 32 && !pending.has(windowId)) return busy
    const id = randomUUID()

    pending.set(windowId, {
      id,
      owner,
      scope,
      conversation: imageConversation(owner, scope),
      draft,
      cancel: new AbortController(),
      expiresAt: now() + 2 * 60_000,
    })

    return { ok: true, approvalId: id }
  }

  async function save(job: Job, signal: AbortSignal): Promise<ChatImageResult> {
    const { owner, scope, draft, conversation } = job
    const card = find(owner, draft)
    const eligible = () => current(owner) && Boolean(find(owner, draft))

    if (!card || !current(owner) || !(await abortable(authorize(owner, scope), signal)))
      return unavailable
    const input = sourceFor(store, job)

    if (!input.ok) return input
    const key = await abortable(card.readKey(), signal)

    if (!key || !eligible()) return unavailable
    if (draft.sourceId && !store.list(conversation).some(({ id }) => id === draft.sourceId))
      return invalid
    const reply = await abortable(
      requestChatImage(card.baseUrl, key, { draft, source: input.source, signal }, send),
      signal,
    )

    if (!reply.ok) return reply
    if (
      !eligible() ||
      (await abortable(card.readKey(), signal)) !== key ||
      !(await abortable(authorize(owner, scope), signal)) ||
      !eligible()
    )
      return unavailable
    signal.throwIfAborted()
    try {
      return { ok: true, attachment: store.save(conversation, reply.bytes) }
    } catch {
      return storageFailed
    }
  }

  async function run(windowId: number, id: unknown): Promise<ChatImageResult> {
    const job = pending.get(windowId)

    if (!job || job.id !== id) return expired
    pending.delete(windowId)
    if (job.expiresAt <= now()) return expired
    if (active.size) return busy
    const deadline = AbortSignal.timeout(timeoutMs)
    const signal = AbortSignal.any([job.owner.signal, job.cancel.signal, deadline])

    active.set(windowId, job)
    try {
      return await save(job, signal)
    } catch {
      return interrupted(job, deadline, current(job.owner))
    } finally {
      active.delete(windowId)
    }
  }

  return {
    list,
    prepare,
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
    },
    refresh() {
      for (const job of active.values()) if (!find(job.owner, job.draft)) job.cancel.abort()
    },
    clear(owner: Owner, scope: ChatImageScope) {
      const conversation = imageConversation(owner, scope)

      for (const [id, job] of pending) if (job.conversation === conversation) pending.delete(id)
      for (const job of active.values()) if (job.conversation === conversation) job.cancel.abort()
      store.clear(conversation)
    },
    close() {
      pending.clear()
      for (const job of active.values()) job.cancel.abort()
    },
  }
}
