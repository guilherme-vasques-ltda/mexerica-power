// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useId, useRef } from 'react'

import { loadComposerDraft, saveComposerDraft } from '../../components/agent/panel/composerDrafts'

type ComposerAttachmentTarget = {
  draftKey: string
  visible: boolean
  attachFile: (filePath: string) => void
}

const targets = new Map<string, ComposerAttachmentTarget>()

function registerComposerAttachmentTarget(
  ownerKey: string,
  target: ComposerAttachmentTarget,
): () => void {
  targets.set(ownerKey, target)

  return () => {
    if (targets.get(ownerKey) === target) targets.delete(ownerKey)
  }
}

function saveDraftAttachment(draftKey: string, filePath: string): void {
  const existing = loadComposerDraft(draftKey) ?? { text: '', filePaths: [], folderPaths: [] }

  if (existing.filePaths.includes(filePath)) return
  saveComposerDraft(draftKey, {
    ...existing,
    filePaths: [...existing.filePaths, filePath],
  })
}

/** Adds a local file to a conversation's composer, directly when mounted or in its stored draft. */
export function deliverComposerAttachment(
  draftKey: string,
  filePath: string,
): { visible: boolean } {
  const matches = [...targets.values()].filter((target) => target.draftKey === draftKey)
  const target = matches.find((item) => item.visible) ?? matches[0]

  if (target) {
    target.attachFile(filePath)

    return { visible: target.visible }
  }
  saveDraftAttachment(draftKey, filePath)

  return { visible: false }
}

export function useComposerAttachmentTarget(
  draftKey: string | undefined,
  visible: boolean,
  attachFile: (filePath: string) => void,
): void {
  const ownerKey = useId()
  const attachFileRef = useRef(attachFile)

  useEffect(() => {
    attachFileRef.current = attachFile
  })

  useEffect(() => {
    if (!draftKey) return

    return registerComposerAttachmentTarget(ownerKey, {
      draftKey,
      visible,
      attachFile: (filePath) => attachFileRef.current(filePath),
    })
  }, [ownerKey, draftKey, visible])
}
