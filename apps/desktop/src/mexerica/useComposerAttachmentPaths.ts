import { useRef, useState } from 'react'

import type { SetStateAction } from 'react'

export function useComposerAttachmentPaths() {
  const [{ filePaths, deferredPreviewPaths, rev: fileRev }, setAttachments] = useState<{
    filePaths: string[]
    deferredPreviewPaths: string[]
    rev: number
  }>({ filePaths: [], deferredPreviewPaths: [], rev: 0 })
  // Paths picked as directories (vs single files); payload stays a flat `string[]`.
  const [{ folders: folderPaths, rev: folderRev }, setFolderState] = useState<{
    folders: Set<string>
    rev: number
  }>(() => ({ folders: new Set(), rev: 0 }))
  const queuedFileRevRef = useRef(0)
  const queuedFolderRevRef = useRef(0)
  // Image chips change the DOM immediately. A send or a second paste in the same
  // batch must see the paths that belong to those chips.
  const pathsRef = useRef(filePaths)

  function setFilePaths(update: SetStateAction<string[]>) {
    const seq = ++queuedFileRevRef.current
    const paths = typeof update === 'function' ? update(pathsRef.current) : update

    pathsRef.current = paths
    setAttachments((current) => ({
      filePaths: paths,
      deferredPreviewPaths: current.deferredPreviewPaths.filter((path) => paths.includes(path)),
      rev: Math.max(current.rev, seq),
    }))
  }

  function setFolderPaths(update: SetStateAction<Set<string>>) {
    const seq = ++queuedFolderRevRef.current

    setFolderState((current) => ({
      folders: typeof update === 'function' ? update(current.folders) : update,
      rev: Math.max(current.rev, seq),
    }))
  }

  function restoreAttachments(paths: string[], deferred: string[] = []) {
    const seq = ++queuedFileRevRef.current

    pathsRef.current = paths
    setAttachments((current) => ({
      filePaths: paths,
      deferredPreviewPaths: deferred,
      rev: Math.max(current.rev, seq),
    }))
  }

  function addDeferredFiles(paths: string[]) {
    const seq = ++queuedFileRevRef.current
    const next = [...new Set([...pathsRef.current, ...paths])]

    pathsRef.current = next
    setAttachments((current) => ({
      filePaths: next,
      deferredPreviewPaths: [...new Set([...current.deferredPreviewPaths, ...paths])],
      rev: Math.max(current.rev, seq),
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

  function hasPendingAttachmentEdit() {
    return queuedFileRevRef.current !== fileRev || queuedFolderRevRef.current !== folderRev
  }

  return {
    filePaths,
    readFilePaths: () => pathsRef.current,
    deferredPreviewPaths,
    folderPaths,
    hasPendingAttachmentEdit,
    setFilePaths,
    setFolderPaths,
    restoreAttachments,
    addDeferredFiles,
    allowAttachmentPreviews,
  }
}
