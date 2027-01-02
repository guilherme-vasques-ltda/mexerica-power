import { CHAT_IMAGE_REFERENCE_LIMIT } from '../../../shared/mexerica/chat-image-advanced.ts'

import type {
  ChatImageAspectRatio,
  ChatImageReference,
  ChatImageSize,
} from '../../../shared/mexerica/chat-image-advanced.ts'

export function imageReferenceKey({ kind, id }: ChatImageReference) {
  return `${kind}:${id}`
}

export function appendImageReferences<T extends ChatImageReference>(
  current: readonly T[],
  added: readonly T[],
  limit: number,
): T[] | undefined {
  const seen = new Set(current.map(imageReferenceKey))
  const next = [...current]

  for (const image of added) {
    const key = imageReferenceKey(image)

    if (seen.has(key)) continue
    seen.add(key)
    next.push(image)
    if (next.length > Math.min(limit, CHAT_IMAGE_REFERENCE_LIMIT)) return undefined
  }

  return next
}

export function moveImageReference<T>(references: readonly T[], index: number, step: -1 | 1) {
  const target = index + step

  if (index < 0 || index >= references.length || target < 0 || target >= references.length)
    return references

  const next = [...references]

  ;[next[target], next[index]] = [next[index], next[target]]

  return next
}

export function imageSizesForAspect(sizes: readonly ChatImageSize[], ratio?: ChatImageAspectRatio) {
  return sizes.filter((item) => item.aspectRatio === ratio)
}
