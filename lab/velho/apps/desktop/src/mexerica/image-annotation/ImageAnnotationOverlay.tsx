// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ActiveAnnotationSession } from './ActiveAnnotationSession'

import type { Size } from './annotationModel'

export function ImageAnnotationOverlay(props: {
  imageUrl: string
  fileName: string
  naturalSize: Size
  loadOriginalImage?: () => Promise<Blob | null>
  onSave: (file: File) => Promise<void>
  onCancel: () => void
}) {
  return (
    <ActiveAnnotationSession {...props}>
      {({ overlay, toolbar }) => (
        <>
          {overlay}
          {toolbar}
        </>
      )}
    </ActiveAnnotationSession>
  )
}
