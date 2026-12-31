// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The composer's attachment row, with what has to be said about the photos in it.
import { AttachmentChips } from '../../components/agent/panel/composerAttachments'
import { isImageAttachmentPath } from '../../components/agent/panel/attachments'

import { ImageInputNotice } from './ImageInputNotice'

import type { ModelControl } from '../../components/agent/panel/ModelSelector'
import type { useComposerPaste } from '../../components/agent/panel/useComposerPaste'
import type { ComposerState } from '../../components/agent/panel/useComposerState'

export function ComposerAttachments({
  state,
  pastes,
  picker,
  locked,
}: {
  state: ComposerState
  pastes: ReturnType<typeof useComposerPaste>
  /** Absent where nothing is sent from here. */
  picker: ModelControl | undefined
  locked: boolean
}) {
  const { filePaths, folderPaths } = state
  // The same rule that gives a file a thumbnail, also for a paste still being saved.
  const hasImage = [
    ...filePaths.filter((path) => !folderPaths.has(path)),
    ...pastes.items.filter((item) => item.status === 'pending').map((item) => item.name),
  ].some(isImageAttachmentPath)

  return (
    <>
      {(filePaths.length > 0 || pastes.items.length > 0) && (
        <AttachmentChips
          filePaths={filePaths}
          folderPaths={folderPaths}
          imageThumbs={state.imageThumbs}
          deferredPreviewPaths={state.deferredPreviewPaths}
          onPreview={(path) => state.allowAttachmentPreviews([path])}
          onRemove={(path) => {
            pastes.cancelSend()
            state.removeAttachment(path)
          }}
          pastes={pastes}
          onReplaceImage={state.replaceImageAttachment}
        />
      )}
      <ImageInputNotice control={hasImage ? picker : undefined} locked={locked} />
    </>
  )
}
