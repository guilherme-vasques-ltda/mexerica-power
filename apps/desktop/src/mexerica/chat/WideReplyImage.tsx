import { MediaPreview } from '../../components/agent/panel/MediaPreview'
import { t } from '../../i18n'
import { PrivateMedia } from '../broadcast-mode/PrivateMedia'

import type { ViewerKind } from '../../components/agent/panel/transferDownloads'
import type { FileTransferFile } from '../../types'

/**
 * An image a Bot cites in its answer (a diagram, a before-and-after board, a screenshot): shown at
 * the message's width, whole, so it reads in place; a click opens it full size.
 */
export function WideReplyImage({
  url,
  itemKey = url,
  name,
  onOpen,
  onError,
}: {
  url: string
  itemKey?: string
  name: string
  onOpen: () => void
  onError: () => void
}) {
  return (
    <PrivateMedia itemKey={itemKey} className="block w-fit max-w-full">
      <button
        type="button"
        onClick={onOpen}
        aria-label={t('Preview {name}', { name })}
        className="block max-w-full cursor-zoom-in"
      >
        <img
          src={url}
          alt={name}
          onError={onError}
          className="block max-h-96 max-w-full rounded-lg border border-line-control bg-surface-sheet object-contain"
        />
      </button>
    </PrivateMedia>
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
      itemKey={file.id}
      url={file.downloadUrl}
      name={alt?.trim() ? alt : file.fileName}
      onOpen={onOpen}
      onError={onError}
    />
  )
}
