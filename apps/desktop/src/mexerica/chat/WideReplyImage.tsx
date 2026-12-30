import { MediaPreview } from '../../components/agent/panel/MediaPreview'
import { t } from '../../i18n'

import { TransferImage } from './TransferImage'

import type { ViewerKind } from '../../components/agent/panel/transferDownloads'
import type { FileTransferFile } from '../../types'

/**
 * An image a Bot cites in its answer (a diagram, a before-and-after board, a screenshot): shown at
 * the message's width, whole, so it reads in place; a click opens it full size.
 */
export function WideReplyImage({
  url,
  preview,
  name,
  onOpen,
  onError,
}: {
  url: string
  preview?: string
  name: string
  onOpen: () => void
  onError: () => void
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={t('Preview {name}', { name })}
      className="block max-w-full cursor-zoom-in"
    >
      <TransferImage
        url={url}
        preview={preview}
        alt={name}
        onError={onError}
        className="block max-h-96 max-w-full rounded-lg border border-line-control bg-surface-sheet object-contain"
      />
    </button>
  )
}

/** A file a Bot cites in its answer: an image wide, anything else as the chat's media preview. */
export function CitedMedia(props: {
  file: FileTransferFile
  kind: ViewerKind | null
  alt?: string
  onOpen: () => void
  onError: () => void
}) {
  const { file, kind, alt, onOpen, onError } = props

  if (kind !== 'image' || !file.downloadUrl) return <MediaPreview {...props} />

  return (
    <WideReplyImage
      url={file.downloadUrl}
      preview={file.imagePreview}
      name={alt?.trim() ? alt : file.fileName}
      onOpen={onOpen}
      onError={onError}
    />
  )
}
