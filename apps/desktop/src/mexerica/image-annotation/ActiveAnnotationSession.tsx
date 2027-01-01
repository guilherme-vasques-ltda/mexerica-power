// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useRef } from 'react'

import { AnnotationLayer } from './AnnotationLayer'
import { AnnotationToolbar } from './AnnotationToolbar'
import { useAnnotationController } from './useAnnotationController'

import type { ActiveStroke } from './AnnotationLayer'
import type { Size } from './annotationModel'
import type { ReactNode, RefObject } from 'react'

export function ActiveAnnotationSession({
  imageUrl,
  fileName,
  naturalSize,
  loadOriginalImage,
  onSave,
  onCancel,
  keyScope,
  children,
}: {
  imageUrl: string
  fileName: string
  naturalSize: Size
  loadOriginalImage?: () => Promise<Blob | null>
  onSave: (file: File) => Promise<void>
  onCancel: () => void
  keyScope?: RefObject<HTMLElement | null>
  children: (parts: { overlay: ReactNode; toolbar: ReactNode }) => ReactNode
}) {
  const svgRef = useRef<SVGSVGElement>(null)
  const activeStrokeRef = useRef<ActiveStroke | null>(null)
  const doneButtonRef = useRef<HTMLButtonElement>(null)
  const ctrl = useAnnotationController({
    imageUrl,
    fileName,
    naturalSize,
    loadOriginalImage,
    onSave,
    onCancel,
    svgRef,
    doneButtonRef,
    keyScope,
    hasActiveStroke: () => activeStrokeRef.current !== null,
  })

  return children({
    overlay: (
      <AnnotationLayer
        ctrl={ctrl}
        fileName={fileName}
        naturalSize={naturalSize}
        svgRef={svgRef}
        activeStrokeRef={activeStrokeRef}
        doneButtonRef={doneButtonRef}
      />
    ),
    toolbar: (
      <AnnotationToolbar
        tool={ctrl.tool}
        swatchId={ctrl.swatchId}
        canUndo={Boolean(ctrl.labelDraft) || ctrl.history.past.length > 0}
        canClear={ctrl.history.marks.length > 0}
        saving={ctrl.saving}
        doneButtonRef={doneButtonRef}
        onSelectTool={ctrl.selectTool}
        onSelectSwatch={ctrl.updateSwatch}
        onUndo={ctrl.undo}
        onClear={ctrl.clearAll}
        onCancel={onCancel}
        onSave={() => void ctrl.handleSave()}
      />
    ),
  })
}
