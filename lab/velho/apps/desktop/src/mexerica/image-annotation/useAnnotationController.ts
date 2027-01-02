// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useEffect, useRef, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { isMac } from '../../lib/platform'

import {
  clearMarks,
  EMPTY_HISTORY,
  isImeKey,
  pushMarks,
  TOOL_SHORTCUTS,
  undoMarks,
} from './annotationModel'
import { AnnotationSizeLimitError, flattenAnnotatedImage } from './flattenAnnotation'
import { DEFAULT_SWATCH_ID, resolveSwatchColors } from './palette'

import type { AnnotationTool, Mark, Size } from './annotationModel'
import type { LabelDraft } from './AnnotationTextInput'
import type { RefObject } from 'react'

function mimeTypeFromName(fileName: string): string {
  const lower = fileName.toLowerCase()

  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg'
  if (lower.endsWith('.webp')) return 'image/webp'

  return 'image/png'
}

export function useAnnotationController({
  imageUrl,
  fileName,
  naturalSize,
  loadOriginalImage,
  onSave,
  onCancel,
  svgRef,
  doneButtonRef,
  hasActiveStroke,
  keyScope,
}: {
  imageUrl: string
  fileName: string
  naturalSize: Size
  loadOriginalImage?: () => Promise<Blob | null>
  onSave: (file: File) => Promise<void>
  onCancel: () => void
  svgRef: RefObject<SVGSVGElement | null>
  doneButtonRef: RefObject<HTMLButtonElement | null>
  hasActiveStroke: () => boolean
  /** Set when the editor is not modal: keys typed elsewhere in the app are left alone. */
  keyScope?: RefObject<HTMLElement | null>
}) {
  const [tool, setTool] = useState<AnnotationTool>('draw')
  const [swatchId, setSwatchId] = useState(DEFAULT_SWATCH_ID)
  const [history, setHistory] = useState(EMPTY_HISTORY)
  const [labelDraft, setLabelDraft] = useState<LabelDraft | null>(null)
  const [saving, setSaving] = useState(false)
  const nextIdRef = useRef(0)
  const [previewId, setPreviewId] = useState(1)
  const allocateId = useCallback(() => {
    nextIdRef.current += 1
    setPreviewId(nextIdRef.current + 1)

    return nextIdRef.current
  }, [])

  const commitMarks = useCallback((next: readonly Mark[]) => {
    setHistory((current) => pushMarks(current, next))
  }, [])

  const finishLabel = useCallback(() => {
    if (!labelDraft) return history.marks
    setLabelDraft(null)
    if (!labelDraft.mark) return history.marks
    nextIdRef.current += 1
    const next = [...history.marks, labelDraft.mark]

    commitMarks(next)

    return next
  }, [commitMarks, history.marks, labelDraft])

  const undo = useCallback(() => {
    if (saving) return
    if (labelDraft) {
      setLabelDraft(null)

      return
    }
    setHistory((current) => undoMarks(current))
  }, [labelDraft, saving])

  const clearAll = useCallback(() => {
    if (saving) return
    setLabelDraft(null)
    setHistory((current) => clearMarks(current))
  }, [saving])

  const handleSave = useCallback(async () => {
    if (saving || hasActiveStroke()) return
    const nextMarks = finishLabel()

    if (nextMarks.length === 0) {
      onCancel()

      return
    }
    setSaving(true)

    try {
      const original = loadOriginalImage ? await loadOriginalImage().catch(() => null) : null
      const file = await flattenAnnotatedImage({
        source: original ?? imageUrl,
        fileName,
        mimeType: original?.type || mimeTypeFromName(fileName),
        marks: nextMarks,
        naturalSize,
      })

      await onSave(file)
    } catch (error) {
      if (error instanceof AnnotationSizeLimitError) {
        toast.error(t('Annotated image exceeds upload size limit'))
      } else {
        toast.error(t('Could not save annotated image'))
      }
      setSaving(false)
    }
  }, [
    fileName,
    finishLabel,
    hasActiveStroke,
    imageUrl,
    loadOriginalImage,
    naturalSize,
    onCancel,
    onSave,
    saving,
  ])

  const selectTool = useCallback(
    (next: AnnotationTool) => {
      finishLabel()
      setTool(next)
    },
    [finishLabel],
  )

  const updateSwatch = useCallback(
    (nextSwatchId: string) => {
      setSwatchId(nextSwatchId)
      if (tool === 'erase') setTool('draw')
      const colors = resolveSwatchColors(nextSwatchId, svgRef.current)

      setLabelDraft((current) =>
        current
          ? { ...current, ...colors, mark: current.mark ? { ...current.mark, ...colors } : null }
          : null,
      )
    },
    [svgRef, tool],
  )

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isImeKey(event)) return
      const from = event.target as Node

      if (keyScope && from !== document.body && !keyScope.current?.contains(from)) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        if (saving) return
        if (labelDraft) {
          setLabelDraft(null)
          doneButtonRef.current?.focus({ preventScroll: true })
        } else {
          onCancel()
        }

        return
      }
      const target = event.target as HTMLElement | null

      if (
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable
      )
        return
      const mod = isMac ? event.metaKey : event.ctrlKey
      const otherMod = isMac ? event.ctrlKey : event.metaKey
      const key = event.key.toLowerCase()

      if (mod && !otherMod && !event.altKey && !event.shiftKey && key === 'z') {
        event.preventDefault()
        event.stopPropagation()
        undo()

        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
      if (key in TOOL_SHORTCUTS) {
        event.preventDefault()
        event.stopPropagation()
        selectTool(TOOL_SHORTCUTS[key as keyof typeof TOOL_SHORTCUTS])
      }
    }

    document.addEventListener('keydown', onKeyDown, true)

    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [doneButtonRef, keyScope, labelDraft, onCancel, saving, selectTool, undo])

  return {
    tool,
    swatchId,
    history,
    labelDraft,
    setLabelDraft,
    saving,
    previewId,
    allocateId,
    commitMarks,
    finishLabel,
    undo,
    clearAll,
    handleSave,
    selectTool,
    updateSwatch,
  }
}
