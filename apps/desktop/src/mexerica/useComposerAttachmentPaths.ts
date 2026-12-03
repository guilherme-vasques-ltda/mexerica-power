import { useState } from 'react'

import type { SetStateAction } from 'react'

export function useComposerAttachmentPaths() {
  const [{ filePaths, deferredPreviewPaths }, setAttachments] = useState<{
    filePaths: string[]
    deferredPreviewPaths: string[]
  }>({ filePaths: [], deferredPreviewPaths: [] })

  function setFilePaths(update: SetStateAction<string[]>) {
    setAttachments((current) => {
      const paths = typeof update === 'function' ? update(current.filePaths) : update

      return {
        filePaths: paths,
        deferredPreviewPaths: current.deferredPreviewPaths.filter((path) => paths.includes(path)),
      }
    })
  }

  function restoreAttachments(paths: string[], deferred: string[] = []) {
    setAttachments({ filePaths: paths, deferredPreviewPaths: deferred })
  }

  function addDeferredFiles(paths: string[]) {
    setAttachments((current) => ({
      filePaths: [...new Set([...current.filePaths, ...paths])],
      deferredPreviewPaths: [...new Set([...current.deferredPreviewPaths, ...paths])],
    }))
  }

  function allowAttachmentPreviews(paths: string[]) {
    setAttachments((current) => {
      const deferred = current.deferredPreviewPaths.filter((path) => !paths.includes(path))

      return deferred.length === current.deferredPreviewPaths.length
        ? current
        : { ...current, deferredPreviewPaths: deferred }
    })
  }

  return {
    filePaths,
    deferredPreviewPaths,
    setFilePaths,
    restoreAttachments,
    addDeferredFiles,
    allowAttachmentPreviews,
  }
}
