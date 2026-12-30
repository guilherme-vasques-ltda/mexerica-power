import { useEffect, useState } from 'react'

import { isRegisteredReplyImage, overlaps } from './images'

import type { DisplayedImage } from './images'
import type { RefObject } from 'react'

const MARKER = '[data-reply-image-id][data-reply-image-expires]'
const NONE: DisplayedImage[] = []

function displayedImages(root: HTMLElement, postIds: ReadonlySet<string>) {
  const now = Date.now()
  const bounds = root.getBoundingClientRect()
  const images: DisplayedImage[] = []

  for (const marker of root.querySelectorAll<HTMLElement>(MARKER)) {
    if (!isRegisteredReplyImage(marker)) continue
    const id = marker.closest<HTMLElement>('[data-post-id]')?.dataset.postId
    const key = marker.dataset.replyImageId
    const expiresAt = Date.parse(marker.dataset.replyImageExpires ?? '')

    if (!id || !postIds.has(id) || !key || !Number.isFinite(expiresAt) || expiresAt <= now) continue
    const trigger = marker.matches('button')
      ? (marker as HTMLButtonElement)
      : marker.querySelector('button')
    const image = trigger?.querySelector('img')
    const source = image?.currentSrc || image?.src

    if (!trigger || !image?.complete || !image.naturalWidth || !source) continue
    const rect = image.getBoundingClientRect()

    if (rect.width === 0 || rect.height === 0) continue
    images.push({
      key,
      postId: id,
      label: image.alt,
      source,
      trigger,
      expiresAt,
      visible: overlaps(rect, bounds),
    })
  }

  return images
}

function unchanged(before: readonly DisplayedImage[], after: readonly DisplayedImage[]) {
  return (
    before.length === after.length &&
    before.every((previous, i) => {
      const next = after[i]

      return (
        next &&
        previous.key === next.key &&
        previous.postId === next.postId &&
        previous.visible === next.visible &&
        previous.source === next.source &&
        previous.trigger === next.trigger &&
        previous.label === next.label &&
        previous.expiresAt === next.expiresAt
      )
    })
  )
}

/** Reuses only ready images already rendered by the conversation with the viewer's access. */
export function useDisplayedImages(
  scrollRoot: RefObject<HTMLElement | null>,
  postIds: ReadonlySet<string>,
) {
  const [images, setImages] = useState<DisplayedImage[]>(NONE)

  useEffect(() => {
    const root = scrollRoot.current

    if (!root || !postIds.size) return
    let frame = 0
    let expiry: ReturnType<typeof setTimeout> | undefined
    const measure = () => {
      frame = 0
      const next = document.hidden ? NONE : displayedImages(root, postIds)

      setImages((before) => (unchanged(before, next) ? before : next))
      clearTimeout(expiry)
      const firstExpiry = Math.min(...next.map((image) => image.expiresAt))
      const wait = firstExpiry - Date.now()

      if (wait <= 2_147_483_647) expiry = setTimeout(measure, Math.max(0, wait) + 1)
    }
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    const changes = new MutationObserver(queue)
    const resize = new ResizeObserver(queue)

    changes.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['src', 'data-reply-image-expires', 'data-reply-image-id'],
    })
    resize.observe(root)
    if (root.firstElementChild) resize.observe(root.firstElementChild)
    root.addEventListener('scroll', queue, { passive: true })
    root.addEventListener('load', queue, true)
    root.addEventListener('error', queue, true)
    document.addEventListener('visibilitychange', queue)
    queue()

    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(expiry)
      changes.disconnect()
      resize.disconnect()
      root.removeEventListener('scroll', queue)
      root.removeEventListener('load', queue, true)
      root.removeEventListener('error', queue, true)
      document.removeEventListener('visibilitychange', queue)
    }
  }, [scrollRoot, postIds])

  return postIds.size ? images.filter((image) => postIds.has(image.postId)) : NONE
}
