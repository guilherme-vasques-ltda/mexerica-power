// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useLayoutEffect, useRef } from 'react'

import { isImageAttachmentPath } from './attachments.ts'
import { loadComposerDraft, saveComposerDraft } from './composerDrafts.ts'
import { readEditorContent, restoreEditorText } from './composerSerialize.ts'

import type { ComposerDraft } from './composerDrafts.ts'
import type { ComposerState } from './useComposerState'

const SAVE_DELAY_MS = 250

/** Keep the unsent text and attachments of each conversation's composer across switches and reloads. */
export function useComposerDraft(state: ComposerState, draftKey: string | undefined) {
  const {
    editListenerRef,
    filePaths,
    deferredPreviewPaths,
    folderPaths,
    ref,
    restoreAttachments,
    setFolderPaths,
    syncEmpty,
  } = state
  const pending = useRef<{ key: string; draft: ComposerDraft } | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const restoredAttachments = useRef<Pick<
    ComposerDraft,
    'filePaths' | 'deferredPreviewPaths'
  > | null>(null)
  const activeKey = useRef<string | undefined>(undefined)
  const loadedOnce = useRef(false)

  function flush() {
    window.clearTimeout(timer.current)
    if (pending.current) saveComposerDraft(pending.current.key, pending.current.draft)
    pending.current = null
  }

  function record() {
    const key = activeKey.current

    if (!key || !ref.current) return
    const attachments = restoredAttachments.current ?? { filePaths, deferredPreviewPaths }
    // The Bot chips' places are in the draft's text, before a send trims it.
    const { text, botMentions, memberMentions } = readEditorContent(ref.current)

    pending.current = {
      key,
      draft: {
        text,
        ...(botMentions.length > 0 && { botMentions }),
        ...(memberMentions.length > 0 && { memberMentions }),
        filePaths: attachments.filePaths,
        folderPaths: [...folderPaths],
        ...(attachments.deferredPreviewPaths?.length && {
          deferredPreviewPaths: attachments.deferredPreviewPaths,
        }),
      },
    }
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, SAVE_DELAY_MS)
  }

  useLayoutEffect(() => {
    editListenerRef.current = record
  })

  useEffect(() => {
    const el = ref.current

    if (!draftKey || !el) return
    const switched = loadedOnce.current
    const draft = loadComposerDraft(draftKey)

    loadedOnce.current = true
    activeKey.current = draftKey
    if (switched || draft) {
      restoreEditorText(
        el,
        draft?.text ?? '',
        draft?.filePaths.filter(isImageAttachmentPath).length,
        draft?.botMentions,
        draft?.memberMentions,
      )
      const restored = {
        filePaths: draft?.filePaths ?? [],
        deferredPreviewPaths: draft?.deferredPreviewPaths,
      }

      restoredAttachments.current = restored
      restoreAttachments(restored.filePaths, restored.deferredPreviewPaths)
      setFolderPaths(new Set(draft?.folderPaths ?? []))
      syncEmpty()
    }
    // A reload or a closed window never unmounts the composer, so it saves here too.
    window.addEventListener('pagehide', flush)

    return () => {
      window.removeEventListener('pagehide', flush)
      flush()
      activeKey.current = undefined
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey])

  useEffect(() => {
    if (restoredAttachments.current) {
      if (filePaths !== restoredAttachments.current.filePaths) return
      restoredAttachments.current = null
    }
    record()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filePaths, folderPaths, deferredPreviewPaths])
}
