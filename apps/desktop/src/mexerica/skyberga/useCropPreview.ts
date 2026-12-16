import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { CROP_TTL_MS } from '../../../../../packages/skyberga/src/v1.3.ts'

import { releaseCropSrc, safeCropSrc } from './crop-src.ts'

import type { PointingSelection } from '../../../../../packages/skyberga/src/v1.3.ts'

type Preview = { of: string; src: string | null; failed: boolean }
/** One selection's read: whose it is, the handle it asked by, and the address it holds. */
type Hold = { of: string; ref: string; src: string | null }

/** What names one crop kept by main: whose it is, its handle, and when its 60 s started. */
export type CropHandle = { id: string; ref: string; createdAt: number }

type CropPreviewState = { src: string | null; failed: boolean; drop: (id: string) => void }

/**
 * The preview address of one crop, for as long as it may be seen. It is asked once per crop and
 * checked again here, whoever answered. Every read, every address and every letting go belongs
 * to one crop, named by its id and its handle: the moment that crop changes, reaches its 60 s,
 * is discarded or the panel closes, its address is given back (a `blob:` is revoked) and its
 * read no longer counts. An answer that arrives after that is let go on arrival, never drawn,
 * and never touches the preview of the crop that followed; nor does a discard meant for an
 * earlier one.
 */
export function useCropHandlePreview(
  read: (cropPreviewRef: string) => Promise<string | null>,
  handle: CropHandle | null,
  now: () => number = Date.now,
): CropPreviewState {
  const [preview, setPreview] = useState<Preview | null>(null)
  // The one read that may still be answered. Null as soon as its crop is let go.
  const live = useRef<Hold | null>(null)
  const id = handle?.id ?? null
  const ref = handle?.ref ?? null
  const deadline = handle ? handle.createdAt + CROP_TTL_MS : 0

  const drop = useCallback((selectionId: string) => {
    const hold = live.current

    // Not the selection on screen: whatever is there now is not this caller's to take away.
    if (hold?.of !== selectionId) return
    live.current = null
    releaseCropSrc(hold.src)
    hold.src = null
    setPreview((kept) => (kept?.of === selectionId && kept.src ? { ...kept, src: null } : kept))
  }, [])

  useEffect(() => {
    if (id === null || ref === null) return
    const left = deadline - now()

    if (left <= 0) return
    const hold: Hold = { of: id, ref, src: null }
    const answer = (value: unknown) => {
      const src = safeCropSrc(value)

      // No longer this selection's read: nothing of it is kept, not even for a moment.
      if (live.current !== hold || now() >= deadline) return releaseCropSrc(src)
      hold.src = src

      return setPreview({ of: id, src, failed: src === null })
    }

    live.current = hold
    read(ref).then(answer, () => answer(null))
    const timer = setTimeout(() => drop(id), left)

    return () => {
      clearTimeout(timer)
      if (live.current === hold) live.current = null
      releaseCropSrc(hold.src)
      hold.src = null
      setPreview((kept) => (kept?.of === id ? null : kept))
    }
  }, [id, ref, deadline, read, now, drop])

  // Read by selection, so the address of the last crop is gone in the same render it changes.
  const current = preview && id !== null && preview.of === id ? preview : null

  return { src: current?.src ?? null, failed: current?.failed ?? false, drop }
}

/** The preview of the pending selection: the same rules, with the selection naming the crop. */
export function useCropPreview(
  read: (cropPreviewRef: string) => Promise<string | null>,
  selection: PointingSelection | null,
  now: () => number = Date.now,
): CropPreviewState {
  const id = selection?.selectionId
  const ref = selection?.cropPreviewRef
  const createdAt = selection?.createdAt
  const handle = useMemo(
    () =>
      id === undefined || ref === undefined || createdAt === undefined
        ? null
        : { id, ref, createdAt },
    [id, ref, createdAt],
  )

  return useCropHandlePreview(read, handle, now)
}
