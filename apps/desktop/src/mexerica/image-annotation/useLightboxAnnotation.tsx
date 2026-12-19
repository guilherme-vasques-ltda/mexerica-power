// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { ActiveAnnotationSession } from './ActiveAnnotationSession'

import type { Size } from './annotationModel'
import type { ReactNode } from 'react'

export function useLightboxAnnotation({
  index,
  i,
  visitId,
  still,
  naturalSize,
  initialAnnotating,
  onAnnotateImage,
  loadOriginalImage,
  resetZoom,
}: {
  index: number | null
  i: number
  visitId: number
  still: { url: string; fileName: string } | undefined
  naturalSize: Size
  initialAnnotating: boolean
  onAnnotateImage?: (index: number, file: File) => Promise<void>
  loadOriginalImage?: (index: number) => Promise<Blob | null>
  resetZoom: () => void
}): {
  canAnnotate: boolean
  active: boolean
  start: () => void
  exit: () => void
  render: (
    children: (parts: { overlay?: ReactNode; toolbar?: ReactNode }) => ReactNode,
  ) => ReactNode
} {
  const [annotatingKey, setAnnotatingKey] = useState<string | null>(null)
  const [dismissedInitKey, setDismissedInitKey] = useState<string | null>(null)
  const viewKey = index !== null && still ? `${String(visitId)}:${String(i)}:${still.url}` : null
  const canAnnotate = Boolean(
    still && onAnnotateImage && naturalSize.width > 0 && naturalSize.height > 0,
  )
  const active =
    canAnnotate &&
    viewKey !== null &&
    (annotatingKey === viewKey || (initialAnnotating && dismissedInitKey !== viewKey))

  const exit = () => {
    setAnnotatingKey(null)
    setDismissedInitKey(viewKey)
  }

  const start = () => {
    resetZoom()
    setDismissedInitKey(null)
    setAnnotatingKey(viewKey)
  }

  const render = (
    children: (parts: { overlay?: ReactNode; toolbar?: ReactNode }) => ReactNode,
  ): ReactNode =>
    active && still && onAnnotateImage ? (
      <ActiveAnnotationSession
        key={viewKey}
        imageUrl={still.url}
        fileName={still.fileName}
        naturalSize={naturalSize}
        loadOriginalImage={loadOriginalImage ? () => loadOriginalImage(i) : undefined}
        onCancel={exit}
        onSave={async (file) => {
          await onAnnotateImage(i, file)
          exit()
        }}
      >
        {children}
      </ActiveAnnotationSession>
    ) : (
      children({})
    )

  return { canAnnotate, active, start, exit, render }
}
