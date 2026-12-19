// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useEffect, useRef } from 'react'

import { createObjectUrlTracker } from './objectUrlTracker.ts'

import type { ObjectUrlTracker } from './objectUrlTracker.ts'
import type { Dispatch, SetStateAction } from 'react'

/** Pure replacement helper: preserves ordering/[Image #N], revokes old blob URL, or revokes orphaned new blob. */
export function applyImageReplacement({
  filePaths,
  oldPath,
  newPath,
  previewUrl,
  tracker,
  setFilePaths,
  setImageThumbs,
}: {
  filePaths: readonly string[]
  oldPath: string
  newPath: string
  previewUrl: string
  tracker: ObjectUrlTracker
  setFilePaths: Dispatch<SetStateAction<string[]>>
  setImageThumbs: Dispatch<SetStateAction<Record<string, string>>>
}): boolean {
  if (!filePaths.includes(oldPath)) {
    tracker.revokeUrl(previewUrl)

    return false
  }
  if (oldPath !== newPath) tracker.revokeKey(oldPath)
  tracker.track(newPath, previewUrl)
  setFilePaths((prev) => {
    const idx = prev.indexOf(oldPath)

    if (idx < 0) return prev
    const next = [...prev]

    next[idx] = newPath

    return next
  })
  setImageThumbs((prev) => {
    const next = { ...prev }

    if (oldPath !== newPath) delete next[oldPath]
    next[newPath] = previewUrl

    return next
  })

  return true
}

/** Manages blob ObjectURL tracking, pruning, and in-place replacement for annotated composer image attachments. */
export function useImageThumbUrls({
  filePaths,
  setFilePaths,
  setImageThumbs,
}: {
  filePaths: readonly string[]
  setFilePaths: Dispatch<SetStateAction<string[]>>
  setImageThumbs: Dispatch<SetStateAction<Record<string, string>>>
}) {
  const trackerRef = useRef(createObjectUrlTracker())
  const filePathsRef = useRef<readonly string[]>(filePaths)

  useEffect(() => {
    filePathsRef.current = filePaths
    const present = new Set(filePaths)

    for (const key of trackerRef.current.keys()) {
      if (!present.has(key)) trackerRef.current.revokeKey(key)
    }
  }, [filePaths])

  useEffect(() => {
    const tracker = trackerRef.current

    return () => {
      tracker.revokeAll()
    }
  }, [])

  const revokeThumb = useCallback((filePath: string) => {
    trackerRef.current.revokeKey(filePath)
  }, [])

  const replaceImageAttachment = useCallback(
    (oldPath: string, newPath: string, previewUrl: string) => {
      applyImageReplacement({
        filePaths: filePathsRef.current,
        oldPath,
        newPath,
        previewUrl,
        tracker: trackerRef.current,
        setFilePaths,
        setImageThumbs,
      })
    },
    [setFilePaths, setImageThumbs],
  )

  return { revokeThumb, replaceImageAttachment }
}
