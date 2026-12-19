// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { useRef, useState } from 'react'

import { t } from '../../i18n'

import {
  arrowGeometry,
  displayToNatural,
  findHitMarkIndex,
  LABEL_FONT_FAMILY,
  LABEL_FONT_WEIGHT,
  LABEL_SCREEN_SIZE,
  labelOutlineWidth,
  STROKE_SCREEN_WIDTH,
  strokeBounds,
  strokePath,
} from './annotationModel'
import { AnnotationTextInput } from './AnnotationTextInput'
import { AnnotationToolbar } from './AnnotationToolbar'
import { resolveSwatchColors } from './palette'
import { useAnnotationController } from './useAnnotationController'

import type { Mark, Point, Size, TextMark } from './annotationModel'
import type { PointerEvent } from 'react'

type ActiveStroke = {
  kind: 'draw' | 'arrow'
  pointerId: number
  color: string
  width: number
  points: Point[]
}

function TextMarkSvg({ mark }: { mark: TextMark }) {
  return (
    <text
      x={mark.x}
      y={mark.y}
      fill={mark.color}
      stroke={mark.outline}
      strokeWidth={labelOutlineWidth(mark.size)}
      fontFamily={LABEL_FONT_FAMILY}
      fontWeight={LABEL_FONT_WEIGHT}
      fontSize={mark.size}
      direction="ltr"
      style={{ paintOrder: 'stroke' }}
    >
      {mark.text}
    </text>
  )
}

export function ImageAnnotationOverlay({
  imageUrl,
  fileName,
  naturalSize,
  onSave,
  onCancel,
}: {
  imageUrl: string
  fileName: string
  naturalSize: Size
  onSave: (file: File) => Promise<void>
  onCancel: () => void
}) {
  const [liveMark, setLiveMark] = useState<Mark | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const activeStrokeRef = useRef<ActiveStroke | null>(null)
  const doneButtonRef = useRef<HTMLButtonElement>(null)
  const ctrl = useAnnotationController({
    imageUrl,
    fileName,
    naturalSize,
    onSave,
    onCancel,
    svgRef,
    doneButtonRef,
    hasActiveStroke: () => activeStrokeRef.current !== null,
  })

  const pointFromEvent = (event: PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()

    return displayToNatural(
      event.clientX,
      event.clientY,
      { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
      naturalSize,
    )
  }

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0 || ctrl.saving || activeStrokeRef.current) return
    event.preventDefault()
    event.stopPropagation()
    const { x, y, scale } = pointFromEvent(event)

    if (ctrl.tool === 'erase') {
      const hitIndex = findHitMarkIndex(ctrl.history.marks, { x, y }, Math.max(8, 8 * scale))

      if (hitIndex >= 0) ctrl.commitMarks(ctrl.history.marks.filter((_, idx) => idx !== hitIndex))

      return
    }
    const colors = resolveSwatchColors(ctrl.swatchId, svgRef.current)

    if (ctrl.tool === 'text') {
      ctrl.finishLabel()
      ctrl.setLabelDraft({
        anchor: { x, y },
        size: LABEL_SCREEN_SIZE * scale,
        color: colors.color,
        outline: colors.outline,
        input: '',
        mark: null,
      })

      return
    }
    event.currentTarget.setPointerCapture?.(event.pointerId)
    activeStrokeRef.current = {
      kind: ctrl.tool,
      pointerId: event.pointerId,
      color: colors.color,
      width: STROKE_SCREEN_WIDTH * scale,
      points: [{ x, y }],
    }
  }

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const active = activeStrokeRef.current

    if (!active || active.pointerId !== event.pointerId) return
    const { x, y } = pointFromEvent(event)

    if (active.kind === 'arrow') {
      const geo = arrowGeometry(active.points[0]!, { x, y }, active.width, naturalSize)

      setLiveMark(
        geo
          ? {
              id: -1,
              kind: 'arrow',
              color: active.color,
              width: active.width,
              path: geo.path,
              from: active.points[0]!,
              to: geo.tip,
              bounds: geo.bounds,
            }
          : null,
      )

      return
    }
    active.points.push({ x, y })
    setLiveMark({
      id: -1,
      kind: 'draw',
      color: active.color,
      width: active.width,
      path: strokePath(active.points),
      points: [...active.points],
      bounds: strokeBounds(active.points, active.width),
    })
  }

  const finishStroke = (event: PointerEvent<SVGSVGElement>) => {
    const active = activeStrokeRef.current

    if (!active || active.pointerId !== event.pointerId) return
    activeStrokeRef.current = null
    setLiveMark(null)
    if (event.type !== 'pointerup') return
    const { x, y } = pointFromEvent(event)
    const id = ctrl.allocateId()

    if (active.kind === 'arrow') {
      const geo = arrowGeometry(active.points[0]!, { x, y }, active.width, naturalSize)

      if (!geo) return
      ctrl.commitMarks([
        ...ctrl.history.marks,
        {
          id,
          kind: 'arrow',
          color: active.color,
          width: active.width,
          path: geo.path,
          from: active.points[0]!,
          to: geo.tip,
          bounds: geo.bounds,
        },
      ])

      return
    }
    if (active.points.length < 2) return
    ctrl.commitMarks([
      ...ctrl.history.marks,
      {
        id,
        kind: 'draw',
        color: active.color,
        width: active.width,
        path: strokePath(active.points),
        points: [...active.points],
        bounds: strokeBounds(active.points, active.width),
      },
    ])
  }

  const renderMark = (mark: Mark) =>
    mark.kind === 'text' ? (
      <TextMarkSvg key={mark.id} mark={mark} />
    ) : (
      <path key={mark.id} d={mark.path} stroke={mark.color} strokeWidth={mark.width} fill="none" />
    )

  return (
    <>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${naturalSize.width} ${naturalSize.height}`}
        preserveAspectRatio="none"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
        role="img"
        aria-label={t('Annotate {name}', { name: fileName })}
        className={clsx(
          'absolute inset-0 h-full w-full touch-none rounded-lg',
          ctrl.tool === 'draw' || ctrl.tool === 'arrow'
            ? 'cursor-crosshair'
            : ctrl.tool === 'text'
              ? 'cursor-text'
              : 'cursor-pointer',
        )}
        onClick={(event) => event.stopPropagation()}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
        onLostPointerCapture={finishStroke}
      >
        {ctrl.history.marks.map(renderMark)}
        {liveMark && renderMark(liveMark)}
        {ctrl.labelDraft?.mark && <TextMarkSvg mark={ctrl.labelDraft.mark} />}
      </svg>

      {ctrl.labelDraft && (
        <AnnotationTextInput
          draft={ctrl.labelDraft}
          naturalSize={naturalSize}
          nextId={ctrl.previewId}
          onChange={ctrl.setLabelDraft}
          onCommit={() => {
            ctrl.finishLabel()
            doneButtonRef.current?.focus({ preventScroll: true })
          }}
          onCancel={() => {
            ctrl.setLabelDraft(null)
            doneButtonRef.current?.focus({ preventScroll: true })
          }}
        />
      )}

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
    </>
  )
}
