// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { FileText, Film, Image as ImageIcon, Music } from 'lucide-react'

import type { SvgSource } from '../../../mexerica/svg-frame/useSvgFile'
import type { PdfSource } from './MediaPreview'

export type LightboxImage =
  | {
      /** The stored file, whose signed `url` changes. */
      id?: string
      url: string
      fileName: string
      /** Played with controls instead of shown as a still. */
      video?: boolean
      audio?: boolean
    }
  | {
      fileName: string
      /** Framed full size; its bytes are read through the main process. */
      pdf: PdfSource
    }
  | {
      id?: string
      fileName: string
      /** Drawn in the isolated frame; read like a PDF. */
      svg: SvgSource
    }

/** One entry of the viewer's group, as its bar and side panel list it. */
export type ViewerItem = {
  /** The same for one file in its thumbnail and in the viewer. */
  key: string
  /** Shown instead of the file name while the image is covered. */
  shownName?: string
  fileName: string
  kind: 'image' | 'video' | 'audio' | 'pdf'
  /** Set for media with a direct URL; the side panel shows stills as thumbnails. */
  url?: string
}

export const KIND_ICON = { image: ImageIcon, video: Film, audio: Music, pdf: FileText }

function kindOf(image: LightboxImage): ViewerItem['kind'] {
  if ('pdf' in image) return 'pdf'
  if ('svg' in image) return 'image'
  if (image.video) return 'video'
  if (image.audio) return 'audio'

  return 'image'
}

export function viewerItemKey(image: LightboxImage): string {
  if ('pdf' in image) return image.pdf.fileId
  if ('svg' in image) return image.svg.fileId

  return image.id ?? image.url
}

export function viewerItem(image: LightboxImage): ViewerItem {
  return {
    key: viewerItemKey(image),
    fileName: image.fileName,
    kind: kindOf(image),
    url: 'url' in image ? image.url : undefined,
  }
}
