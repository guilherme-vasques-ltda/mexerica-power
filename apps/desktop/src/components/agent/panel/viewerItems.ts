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

export function viewerItem(image: LightboxImage): ViewerItem {
  return {
    fileName: image.fileName,
    kind: kindOf(image),
    url: 'url' in image ? image.url : undefined,
  }
}
