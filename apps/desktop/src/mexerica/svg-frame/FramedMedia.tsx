import { PdfFrame } from '../../components/agent/panel/MediaPreview'

import { SvgViewer } from './SvgViewer'

import type { LightboxImage } from '../../components/agent/panel/viewerItems'
import type { ZoomableImageProps } from '../../components/agent/panel/ZoomableImage'

/** A file the full-size viewer shows in a frame, not as an image or a player. */
export function FramedMedia({
  image,
  ...viewer
}: { image: Exclude<LightboxImage, { url: string }> } & Omit<
  ZoomableImageProps,
  'url' | 'fileName' | 'drawing'
>) {
  if ('pdf' in image)
    return (
      <PdfFrame
        key={`${image.pdf.groupId}:${image.pdf.fileId}`}
        source={image.pdf}
        name={image.fileName}
      />
    )

  return (
    <SvgViewer
      key={`${image.svg.groupId}:${image.svg.fileId}`}
      source={image.svg}
      fileName={image.fileName}
      {...viewer}
    />
  )
}
