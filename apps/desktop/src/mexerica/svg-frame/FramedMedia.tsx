import { PdfFrame } from '../../components/agent/panel/MediaPreview'

import { SvgFile } from './SvgFile'

import type { LightboxImage } from '../../components/agent/panel/viewerItems'

/** A file the full-size viewer shows in a frame, not as an image or a player. */
export function FramedMedia({ image }: { image: Exclude<LightboxImage, { url: string }> }) {
  if ('pdf' in image)
    return (
      <PdfFrame
        key={`${image.pdf.groupId}:${image.pdf.fileId}`}
        source={image.pdf}
        name={image.fileName}
      />
    )

  return (
    <SvgFile
      key={`${image.svg.groupId}:${image.svg.fileId}`}
      source={image.svg}
      name={image.fileName}
      className="h-full w-full rounded-lg shadow-2xl"
    />
  )
}
