// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useEffect, useRef } from 'react'

import { createObjectUrlTracker } from './saveAnnotatedAttachment'

import type { Dispatch, SetStateAction } from 'react'

/** Manages blob ObjectURL tracking and in-place replacement for annotated composer image attachments. */
export function useImageThumbUrls({
  setFilePaths,
  setImageThumbs,
}: {
  setFilePaths: Dispatch<SetStateAction<string[]>>
  setImageThumbs: Dispatch<SetStateAction<Record<string, string>>>
}) {
  const trackerRef = useRef(createObjectUrlTracker())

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
      trackerRef.current.revokeKey(oldPath)
      trackerRef.current.track(newPath, previewUrl)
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
    },
    [setFilePaths, setImageThumbs],
  )

  return { revokeThumb, replaceImageAttachment }
}
