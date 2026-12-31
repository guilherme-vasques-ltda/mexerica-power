import { PreviewVideo } from '../chat-ui/PreviewVideo'
import { FramedMedia } from '../svg-frame/FramedMedia'

import { viewerItemKey } from '../../components/agent/panel/viewerItems'
import { ZoomableImage } from '../../components/agent/panel/ZoomableImage'

import type { ImageZoom } from '../../components/agent/panel/useImageZoom'
import type { Visit } from '../../components/agent/panel/useViewerVisit'
import type { LightboxImage } from '../../components/agent/panel/viewerItems'
import type { ReactNode } from 'react'

/** What the viewer draws full size for one file. */
export function ViewerMedia({
  image,
  zoom,
  visit,
  enter,
  onLanded,
  onClose,
  overlay,
  annotating,
}: {
  image: LightboxImage
  zoom: ImageZoom
  visit: Visit
  enter: boolean
  onLanded: () => void
  onClose: () => void
  overlay?: ReactNode
  annotating: boolean
}) {
  const viewer = { zoom, open: visit.open, enter, opener: visit.from, onLanded, onDismiss: onClose }

  if (!('url' in image)) return <FramedMedia image={image} {...viewer} />
  if (image.video)
    return (
      <PreviewVideo
        key={image.id ?? image.url}
        id={image.id ?? image.url}
        src={image.url}
        name={image.fileName}
        onReviewed={visit.open ? onClose : undefined}
      />
    )
  if (image.audio)
    return <audio key={image.url} src={image.url} controls autoPlay className="w-full max-w-md" />

  return (
    <ZoomableImage
      key={`${String(visit.id)}:${image.url}`}
      itemKey={viewerItemKey(image)}
      url={image.url}
      fileName={image.fileName}
      {...viewer}
      overlay={overlay}
      disableInteractions={annotating}
    />
  )
}
