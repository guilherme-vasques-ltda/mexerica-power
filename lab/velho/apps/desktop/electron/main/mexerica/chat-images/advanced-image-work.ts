import { createHash } from 'node:crypto'

import { CHAT_IMAGE_REFERENCE_LIMIT } from '../../../../shared/mexerica/chat-image-advanced.ts'

import { advancedImageDraft, imageId, imageScope } from './input.ts'
import { abortable } from './models.ts'
import {
  cleanImageReference,
  createReferenceFiles,
  MAX_REFERENCE_PREVIEW_BYTES,
  MAX_REFERENCE_TOTAL_BYTES,
  referenceDimensions,
} from './reference-files.ts'
import { imageConversation } from './store.ts'

import type {
  ChatImageFile,
  ChatImageReference,
} from '../../../../shared/mexerica/chat-image-advanced.ts'
import type {
  ChatImageAdvancedPrepared,
  ChatImageFailure,
} from '../../../../shared/mexerica/chat-images.ts'
import type { VisionCard } from '../vision/cards.ts'
import type { ChatImageServiceOptions, ImageScope, QueueImage } from './service.ts'

type Draft = NonNullable<ReturnType<typeof advancedImageDraft>>
type Reference = NonNullable<ReturnType<typeof cleanImageReference>>
export type AdvancedWork = Pick<Draft, 'output' | 'references'> & {
  windowId: number
  credential: string
  versions: readonly string[]
}

const fingerprint = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')

export const sameAdvancedKey = (value: string, work: AdvancedWork) =>
  fingerprint(value) === work.credential
const fileOwner = ({ owner, conversation }: ImageScope) => `${conversation}:${owner.epoch}`
const unavailable = { ok: false, reason: 'unavailable' } as const
const invalid = { ok: false, reason: 'invalid' } as const
const cancelled = { ok: false, reason: 'cancelled' } as const

type Options = {
  store: ChatImageServiceOptions['store']
  now: () => number
  session: ChatImageServiceOptions['session']
  scopeFor: (input: unknown) => Promise<ImageScope | null>
  find: (owner: ImageScope['owner'], draft: Draft) => VisionCard | undefined
  queue: QueueImage
}

export function createAdvancedImageWork({ store, now, session, scopeFor, find, queue }: Options) {
  const files = createReferenceFiles(now)
  const preparing = new Map<number, { cancel: AbortController; conversation: string }>()

  function cancel(windowId: number, conversation?: string) {
    const previous = preparing.get(windowId)

    if (previous && (conversation === undefined || previous.conversation === conversation)) {
      previous.cancel.abort()
      preparing.delete(windowId)
    }
    if (conversation === undefined) files.clear(windowId)
  }

  async function whileCurrent<T>(
    windowId: number,
    input: unknown,
    work: (scoped: ImageScope, signal: AbortSignal) => Promise<T>,
  ): Promise<T | ChatImageFailure> {
    const owner = session()
    const scope = imageScope(input)

    if (!owner || !scope || owner.signal.aborted) return unavailable
    if (preparing.has(windowId) || preparing.size >= 16) return { ok: false, reason: 'busy' }
    const operation = {
      cancel: new AbortController(),
      conversation: imageConversation(owner, scope),
    }
    const signal = AbortSignal.any([
      owner.signal,
      operation.cancel.signal,
      AbortSignal.timeout(120_000),
    ])

    preparing.set(windowId, operation)
    try {
      const scoped = await abortable(scopeFor(scope), signal)

      if (owner.epoch !== scoped?.owner.epoch || owner.signal.aborted) return unavailable

      return await work(scoped, signal)
    } catch {
      return signal.aborted ? cancelled : invalid
    } finally {
      if (preparing.get(windowId) === operation) preparing.delete(windowId)
    }
  }

  async function reference(
    scoped: ImageScope,
    windowId: number,
    ref: ChatImageReference,
    signal: AbortSignal,
    preview = false,
  ) {
    signal.throwIfAborted()
    if (ref.kind === 'file')
      return files.read(
        windowId,
        fileOwner(scoped),
        ref.id,
        signal,
        preview ? MAX_REFERENCE_PREVIEW_BYTES : undefined,
      )
    const bytes = store.read(
      scoped.conversation,
      ref.id,
      preview ? MAX_REFERENCE_PREVIEW_BYTES : undefined,
    )

    return bytes ? cleanImageReference(bytes) : null
  }

  async function resolve(
    scoped: ImageScope,
    windowId: number,
    references: readonly ChatImageReference[],
    signal: AbortSignal,
    versions?: readonly string[],
  ) {
    const verified: string[] = []
    const images: Reference[] = []
    let bytes = 0

    for (const [i, ref] of references.entries()) {
      const image = await reference(scoped, windowId, ref, signal)

      signal.throwIfAborted()
      if (!image) return null
      bytes += image.bytes.length
      if (bytes > MAX_REFERENCE_TOTAL_BYTES) return null
      const version = fingerprint(image.bytes)

      if (versions) {
        if (versions[i] !== version) return null
        images.push(image)
      } else verified.push(version)
    }

    return { verified, images }
  }

  return {
    cancel,
    clearOwner(scoped: ImageScope) {
      for (const [windowId, operation] of preparing)
        if (operation.conversation === scoped.conversation) cancel(windowId, scoped.conversation)
      files.clearOwner(fileOwner(scoped))
    },
    close() {
      for (const { cancel } of preparing.values()) cancel.abort()
      preparing.clear()
      files.close()
    },
    async prepare(
      this: void,
      windowId: number,
      input: unknown,
      selection: unknown,
    ): Promise<ChatImageAdvancedPrepared> {
      const draft = advancedImageDraft(selection)

      if (!draft) return invalid

      return whileCurrent(windowId, input, async (scoped, signal) => {
        const card = find(scoped.owner, draft)
        const key = card && (await abortable(card.readKey(), signal))

        if (!key || !store.available()) return unavailable
        const references = await resolve(scoped, windowId, draft.references, signal)

        if (!references) return invalid
        const verified = await abortable(scopeFor(scoped.scope), signal)

        if (verified?.owner.epoch !== scoped.owner.epoch) return unavailable
        signal.throwIfAborted()
        const approved = queue(windowId, {
          ...scoped,
          draft: { providerId: draft.providerId, model: draft.model, prompt: draft.prompt },
          advanced: {
            windowId,
            output: draft.output,
            references: draft.references,
            credential: fingerprint(key),
            versions: references.verified,
          },
        })

        return approved.ok
          ? {
              ...approved,
              quote: {
                ...draft.output,
                providerId: draft.providerId,
                model: draft.model,
                operation: draft.references.length ? 'edit' : 'create',
                referenceCount: draft.references.length,
              },
            }
          : approved
      })
    },
    async pick(
      this: void,
      windowId: number,
      input: unknown,
      remaining: unknown,
      choose: () => Promise<readonly string[]>,
    ): Promise<{ ok: true; files: ChatImageFile[] } | ChatImageFailure> {
      if (
        typeof remaining !== 'number' ||
        !Number.isInteger(remaining) ||
        remaining <= 0 ||
        remaining > CHAT_IMAGE_REFERENCE_LIMIT
      )
        return invalid

      return whileCurrent(windowId, input, async (scoped, signal) => {
        const paths = await abortable(choose(), signal)

        if (paths.length > remaining) return invalid
        const verified = await abortable(scopeFor(scoped.scope), signal)

        if (verified?.owner.epoch !== scoped.owner.epoch) return unavailable
        const picked = await files.add(windowId, fileOwner(scoped), paths, signal)

        return picked ? { ok: true, files: picked } : invalid
      })
    },
    async preview(this: void, windowId: number, input: unknown, ref: unknown) {
      if (
        !ref ||
        typeof ref !== 'object' ||
        !('kind' in ref) ||
        !('id' in ref) ||
        (ref.kind !== 'file' && ref.kind !== 'gallery') ||
        !imageId(ref.id)
      )
        return null
      try {
        const scoped = await scopeFor(input)
        const image =
          scoped &&
          (await reference(
            scoped,
            windowId,
            { kind: ref.kind, id: ref.id },
            scoped.owner.signal,
            true,
          ))

        if (!scoped || scoped.owner.signal.aborted || !image) return null
        const dimensions = referenceDimensions(image)

        if (!dimensions || dimensions.width * dimensions.height > 4_194_304) return null

        return { bytes: Uint8Array.from(image.bytes), mime: image.mime }
      } catch {
        return null
      }
    },
    release(this: void, windowId: number, input: unknown, ids: unknown) {
      const owner = session()
      const scope = imageScope(input)

      if (
        !owner ||
        !scope ||
        !Array.isArray(ids) ||
        ids.length > CHAT_IMAGE_REFERENCE_LIMIT ||
        !ids.every(imageId)
      )
        return
      files.release(
        windowId,
        fileOwner({ owner, scope, conversation: imageConversation(owner, scope) }),
        ids,
      )
    },
    async read(scoped: ImageScope, work: AdvancedWork, signal: AbortSignal) {
      return (
        (await resolve(scoped, work.windowId, work.references, signal, work.versions))?.images ??
        null
      )
    },
  }
}
