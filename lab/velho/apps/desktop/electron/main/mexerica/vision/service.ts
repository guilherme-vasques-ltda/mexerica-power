import { isClaudeCodeSignIn } from '../claude-credential.ts'
import { containsProviderKey } from '../compatible-provider-response.ts'

import { visionCards } from './cards.ts'
import { cleanVisionImage } from './image.ts'
import { requestDescription, validRequest } from './request.ts'

import type { VisionSession } from './cards.ts'
import type { VisionProvider, VisionResult } from '../../../../src/mexerica/vision/types.ts'
import type { KeyStore } from '../compatible-connection.ts'
import type { ImageConnections } from '../image-connections.ts'

type Pending = { requestId: string; providerId: string; cancel: AbortController }
type Options = {
  root: string
  keys: KeyStore
  connections?: ImageConnections
  session: () => VisionSession | null
  send?: typeof fetch
  timeoutMs?: number
}

const unavailable = { ok: false, reason: 'unavailable' } as const
const failed = { ok: false, reason: 'failed' } as const

function failure(deadline: AbortSignal, cancel: AbortSignal, current: () => boolean): VisionResult {
  if (deadline.aborted) return { ok: false, reason: 'timeout' }
  if (cancel.aborted) return { ok: false, reason: 'cancelled' }

  return current() ? failed : unavailable
}

// A locked credential store may leave a read pending after the window has closed.
function interruptible<T>(signal: AbortSignal, work: Promise<T>) {
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(new Error('Interrupted'))

    if (signal.aborted) stop()
    else signal.addEventListener('abort', stop, { once: true })
    void work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop))
  })
}

export function createVisionService({
  root,
  keys,
  connections,
  session,
  send = fetch,
  timeoutMs = 60_000,
}: Options) {
  const active = new Map<number, Pending>()

  function catalog() {
    const owner = session()

    return owner && !owner.signal.aborted ? visionCards(root, owner, keys, connections) : []
  }

  const find = (id: string) => catalog().find(({ provider }) => provider.id === id)

  async function providers(): Promise<VisionProvider[]> {
    const owner = session()

    if (!owner || owner.signal.aborted) return []
    const signal = AbortSignal.any([owner.signal, AbortSignal.timeout(timeoutMs)])

    try {
      const visible = new Set<string>()

      for (const card of catalog()) {
        const key = await interruptible(signal, card.readKey())

        if (key && !containsProviderKey(JSON.stringify(card.provider), key)) {
          visible.add(card.provider.id)
        }
      }

      return catalog()
        .filter(({ provider }) => visible.has(provider.id))
        .map(({ provider }) => provider)
    } catch {
      return []
    }
  }

  async function analyze(windowId: number, input: unknown): Promise<VisionResult> {
    if (!validRequest(input)) return { ok: false, reason: 'invalid' }
    if (active.has(windowId)) return { ok: false, reason: 'busy' }
    const owner = session()
    const { requestId, providerId, model } = input
    const card = find(providerId)

    if (!owner || !card?.provider.models.includes(model)) return unavailable
    const cancel = new AbortController()
    const deadline = AbortSignal.timeout(timeoutMs)
    const signal = AbortSignal.any([owner.signal, deadline, cancel.signal])
    const current = () => !signal.aborted && Boolean(find(providerId))

    active.set(windowId, { requestId, providerId, cancel })
    try {
      const image = cleanVisionImage(input.image, input.mime)

      if (!image) return { ok: false, reason: 'invalid' }
      const key = await interruptible(signal, card.readKey())

      if (!key || isClaudeCodeSignIn(key) || !current()) return unavailable
      const text = await interruptible(
        signal,
        requestDescription(card, { ...input, image }, key, signal, send),
      )

      if (!current()) return unavailable
      const currentKey = await interruptible(signal, card.readKey())

      if (currentKey !== key || !current()) return unavailable

      return text ? { ok: true, text } : failed
    } catch {
      return failure(deadline, cancel.signal, current)
    } finally {
      active.delete(windowId)
      cancel.abort()
    }
  }

  function refresh() {
    for (const pending of active.values()) {
      if (!find(pending.providerId)) pending.cancel.abort()
    }
  }
  if (connections) connections.changed = refresh

  return {
    providers,
    analyze,
    refresh,
    cancel(windowId: number, requestId: unknown) {
      const pending = active.get(windowId)

      if (pending && requestId === pending.requestId) pending.cancel.abort()
    },
    close() {
      for (const pending of active.values()) pending.cancel.abort()
    },
  }
}
